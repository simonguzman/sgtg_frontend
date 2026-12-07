import { computed, effect, inject, Injectable, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { first } from 'rxjs/operators';
import { PreliminaryDraftService } from '../../../services/preliminary-draft.service';
import { FileDownloadService } from '../../../../../core/services/filedownload/file-download.service';
import { NotificationService } from '../../../../../shared/components/notifications/services/notification.service';
import { AuthService } from '../../../../../core/services/auth/auth.service';
import { BreadcrumbService } from '../../../../../core/services/breadcrumb/breadcrumb.service';
import { TableButton } from '../../../../../shared/components/table-component/table-component.component';
import { FileDocument } from '../../../../../core/interfaces/file-document.interface';
import { DocumentType } from '../../../../../core/enums/document-type.enum';
import { UserRoleType } from '../../../../../core/enums/user-role-type.enum';
import { NotificationType } from '../../../../../shared/components/notifications/models/notification.model';
import { apiErrorMessage } from '../../../../../core/utils/api-error.utils';
import { PreliminaryDraftEvaluationContext, PreliminaryDraftTabConfiguration } from '../tabs-logic/tab-config.interface';
import { AnteproyectosTabConfig } from '../tabs-logic/anteproyectos.tab';
import { PresentacionesTabConfig } from '../tabs-logic/presentaciones.tab';
import { LoadedDocumentsPreliminaryDraftMapperService } from './loaded-documents-preliminary-draft-mapper.service';
import { LOADED_DOCUMENTS_TABS, LoadedDocumentsTabType, UploadContext } from '../models/loaded-documents-preliminary-draft-page.model';
import { NavigationHistoryService } from '../../../../../core/services/navigation/navigation-history.service';

/**
 * Fachada de los documentos cargados del anteproyecto. Cada pestaña tiene su estrategia (`tabs-logic`) con
 * sus columnas, filas y botones según el rol; la versión vigente es la de mayor número y la remisión vigente,
 * la más reciente. Desde aquí el director radica una versión corregida y el jefe de departamento remite el
 * anteproyecto al Consejo con el formato C.
 */
@Injectable()
export class LoadedDocumentsPreliminaryDraftFacadeService {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly navigation = inject(NavigationHistoryService);
  private readonly preliminaryDraftService = inject(PreliminaryDraftService);
  private readonly downloadService = inject(FileDownloadService);
  private readonly notificationService = inject(NotificationService);
  private readonly authService = inject(AuthService);
  private readonly breadcrumbService = inject(BreadcrumbService);
  private readonly titleService = inject(Title);
  private readonly mapperService = inject(LoadedDocumentsPreliminaryDraftMapperService);

  /** Pestañas de la página. */
  readonly tabs = LOADED_DOCUMENTS_TABS;

  private readonly tabStrategies: Record<string, PreliminaryDraftTabConfiguration> = {
    [LoadedDocumentsTabType.ANTEPROYECTOS]: AnteproyectosTabConfig,
    [LoadedDocumentsTabType.PRESENTACIONES]: PresentacionesTabConfig
  };

  /** Pestaña visible. */
  readonly activeTab = signal<string>(LoadedDocumentsTabType.ANTEPROYECTOS);
  /** Id del anteproyecto, tomado de la ruta. */
  readonly preliminaryDraftId = signal<string | null>(null);
  /** Archivo elegido para cargar, pendiente de confirmar. */
  readonly uploadContext = signal<UploadContext | null>(null);
  /** true con el modal de carga abierto. */
  readonly isUploadModalOpen = signal<boolean>(false);
  /** true con la confirmación de la carga abierta. */
  readonly isConfirmModalOpen = signal<boolean>(false);
  /** Mientras se carga un documento no se abre otra carga (se enviaría dos veces) */
  readonly isUploading = signal<boolean>(false);

  constructor() {
    effect(() => {
      const tab = this.activeTab();
      const tabLabel = tab === LoadedDocumentsTabType.ANTEPROYECTOS
        ? 'Anteproyectos'
        : 'Presentaciones al consejo de facultad';
      this.breadcrumbService.setDynamicBreadcrumb(tabLabel);
      this.breadcrumbService.setDynamicTitle(`Documentos cargados - ${tabLabel}`);
      this.titleService.setTitle(`Documentos cargados - ${tabLabel}`);
    });
  }

  private readonly currentPreliminaryDraft = computed(() => {
    const id = this.preliminaryDraftId();
    if (!id) return null;
    return this.preliminaryDraftService.allPreliminaryDrafts().find(
      preliminaryDraft => preliminaryDraft.preliminaryDraftId === id
    );
  });

  /** Estrategia de la pestaña visible. */
  readonly currentStrategy = computed<PreliminaryDraftTabConfiguration>(() => {
    return this.tabStrategies[this.activeTab()] || AnteproyectosTabConfig;
  });

  /**
   * Datos del usuario y del anteproyecto que usan las estrategias para decidir filas y botones. El
   * administrador cuenta con todos los papeles, para que vea todos los botones; el backend decide qué
   * operaciones le permite.
   */
  readonly evaluationContext = computed<PreliminaryDraftEvaluationContext | null>(() => {
    const preliminaryDraft = this.currentPreliminaryDraft();
    if (!preliminaryDraft) return null;
    const user = this.authService.currentUser();
    const documents = preliminaryDraft.documents || [];
    const isAdmin = this.authService.hasAnyRole([UserRoleType.ADMINISTRADOR]);
    const baseContext: PreliminaryDraftEvaluationContext = {
      preliminaryDraft: preliminaryDraft,
      currentUser: user,
      isAdmin,
      isJefe: isAdmin || this.authService.hasAnyRole([UserRoleType.JEFE_DEP]),
      isDirector: isAdmin || preliminaryDraft?.proposalData?.director?.id === user?.id,
      isAssignedEvaluator: isAdmin
        || (preliminaryDraft?.evaluators?.some((evaluation: { id: string }) => evaluation.id === user?.id) ?? false),
      isConsejoMember: isAdmin || this.authService.hasAnyRole([UserRoleType.CONSEJO]),
      totalEvaluatorsCount: preliminaryDraft?.evaluators?.length || 0,
      latestAnteproyectoId: documents
        .filter(document => document.type === DocumentType.ANTEPROYECTO || document.type === DocumentType.CORRECCION)
        .sort((a, b) => (b.version ?? 0) - (a.version ?? 0))[0]?.id,
      latestPresentacionId: documents
        .filter(document => document.type === DocumentType.FORMATO_C)
        .sort((a, b) => (b.version ?? 0) - (a.version ?? 0))[0]?.id
    };
    return this.currentStrategy().enrichEvaluationContext(baseContext);
  });

  /** Columnas de la pestaña visible. */
  readonly currentColumns = computed(() => this.currentStrategy().columns);

  /** Botones de cabecera de la pestaña visible. */
  readonly currentHeaderButtons = computed(() => {
    const context = this.evaluationContext();
    if (!context) return [];
    return this.currentStrategy().getHeaderButtons(context, this.preliminaryDraftService);
  });

  /** Filas de la pestaña visible. */
  readonly currentTableData = computed(() => {
    const context = this.evaluationContext();
    if (!context?.preliminaryDraft?.documents) return [];
    return this.currentStrategy().getTableData(
      context.preliminaryDraft.documents,
      context,
      this.preliminaryDraftService
    );
  });

  /** Mensaje de la pestaña sin documentos. */
  readonly emptyMessage = computed(() => this.mapperService.getEmptyMessage(this.activeTab()));
  /** Texto del modal de carga según la pestaña. */
  readonly uploadModalDescription = computed(() => this.mapperService.getUploadModalDescription(this.activeTab()));
  /** Rol que carga el documento según la pestaña. */
  readonly uploadModalUserRole = computed(() => this.mapperService.getUploadModalUserRole(this.activeTab()));
  /** Texto de la confirmación de la carga según la pestaña. */
  readonly confirmModalDescription = computed(() => this.mapperService.getConfirmModalDescription(this.activeTab()));

  /** Carga el anteproyecto de la ruta y abre la pestaña indicada en la URL (ej. `?tab=PRESENTACIONES` desde una notificación). */
  init(): void {
    const preliminaryDraftId = this.route.snapshot.paramMap.get('id') || this.route.parent?.snapshot.paramMap.get('id');
    if (preliminaryDraftId) this.preliminaryDraftId.set(preliminaryDraftId);
    const tab = this.route.snapshot.queryParamMap.get('tab');
    if (tab && Object.values(LoadedDocumentsTabType).includes(tab as LoadedDocumentsTabType)) this.activeTab.set(tab);
  }

  /** Cambia de pestaña y la deja en la URL, para que al regresar a esta página se abra la misma */
  changeTab(tab: string): void {
    this.activeTab.set(tab);
    void this.router.navigate([], { relativeTo: this.route, queryParams: { tab }, replaceUrl: true });
  }

  /** Quita la miga propia de la página al salir. */
  destroy(): void {
    this.breadcrumbService.clearDynamicBreadcrumb();
    this.breadcrumbService.setDynamicTitle(null);
  }

  /** Abre el modal de carga del botón de cabecera. */
  handleHeaderButton(button: TableButton): void {
    if (button.action === 'upload_document') {
      if (!this.isUploading()) this.isUploadModalOpen.set(true);
    } else if (button.action) {
      this.router.navigate([button.action], { relativeTo: this.route });
    }
  }

  /** Ejecuta la acción de una fila si está permitida (descargar, evaluar, decidir...). */
  handleTableAction(event: { action: string; row: FileDocument & { allowedActions?: string[] } }): void {
    if (event.row.allowedActions && !event.row.allowedActions.includes(event.action)) {
      this.showRestrictedActionNotification();
      return;
    }
    switch (event.action) {
      case 'download':
        void this.handleDownload(event.row);
        break;
      case 'evaluate':
        this.router.navigate(['review_preliminary_draft'], { relativeTo: this.route });
        break;
      case 'evaluate-presentation':
        this.router.navigate(['evaluate_presentation'], { relativeTo: this.route });
        break;
    }
  }

  /** Guarda el archivo elegido y pide confirmar la carga. */
  onFileSelected(event: UploadContext): void {
    this.uploadContext.set(event);
    this.isUploadModalOpen.set(false);
    this.isConfirmModalOpen.set(true);
  }

  /** Radica la versión corregida o el formato C de la remisión, según la pestaña. */
  async confirmUpload(): Promise<void> {
    const selectedFileData = this.uploadContext();
    const preliminaryDraft = this.currentPreliminaryDraft();
    if (!selectedFileData || !preliminaryDraft?.preliminaryDraftId || this.isUploading()) return;

    this.isUploading.set(true);
    this.showProcessingNotification();

    const esFormatoC = this.currentStrategy().modalConfig.uploadDocumentType === DocumentType.FORMATO_C;
    const carga = esFormatoC
      ? this.preliminaryDraftService.uploadCouncilPresentation(preliminaryDraft.preliminaryDraftId, selectedFileData.file)
      : this.preliminaryDraftService.uploadCorrection(preliminaryDraft.preliminaryDraftId, selectedFileData.file);

    carga
      .pipe(first())
      .subscribe({
        next: () => {
          this.isUploading.set(false);
          this.showSuccessNotification();
          this.cancelUpload();
        },
        error: (err: unknown) => {
          this.isUploading.set(false);
          this.showNotification('Error de carga',
            apiErrorMessage(err, 'No se pudo cargar el documento. Intente nuevamente.'), NotificationType.ERROR);
        }
      });
  }

  /** Descarta la carga pendiente. */
  cancelUpload(): void {
    this.isConfirmModalOpen.set(false);
    this.uploadContext.set(null);
  }

  /** Vuelve a la página anterior o, si no hay, al detalle del anteproyecto. */
  goBack(): void {
    this.navigation.back(() => this.router.navigate(['../'], { relativeTo: this.route }));
  }

  private async handleDownload(document: FileDocument): Promise<void> {
    if (!document.url?.trim()) {
      this.showNotification('Error de descarga', 'No existe una URL válida para este documento.', NotificationType.ERROR);
      return;
    }

    this.showNotification('Descarga iniciada', 'El documento se está descargando.', NotificationType.INFO);

    try {
      await this.downloadService.download(document.url, `${document.name}.pdf`);
    } catch (err) {
      console.error(`Error al descargar el documento ${document.name}:`, err);
      this.showNotification('Error de descarga', `No se pudo descargar ${document.name}. Intente más tarde.`, NotificationType.ERROR);
    }
  }

  private showProcessingNotification(): void {
    this.showNotification('Subiendo documento', 'Estamos procesando y registrando el archivo en el sistema...', NotificationType.INFO);
  }

  private showSuccessNotification(): void {
    this.showNotification('¡Carga exitosa!', 'El nuevo documento ha sido registrado y está disponible para revisión.', NotificationType.CONFIRMATION);
  }

  private showRestrictedActionNotification(): void {
    this.showNotification('Acción no permitida', 'No tiene los permisos requeridos o el estado actual del documento no permite esta acción.', NotificationType.ERROR);
  }

  private showNotification(title: string, message: string, type: NotificationType): void {
    this.notificationService.show({ title, message, type });
  }
}
