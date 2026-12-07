import { inject, Injectable } from '@angular/core';
import { AuthService } from '../../../../../core/services/auth/auth.service';
import { ThesisParticipantsFormatterService } from '../../../services/thesis-participants-formatter.service';
import { FileDownloadService } from '../../../../../core/services/filedownload/file-download.service';
import { NotificationService } from '../../../../../shared/components/notifications/services/notification.service';
import { NotificationType } from '../../../../../shared/components/notifications/models/notification.model';
import { ThesisWork } from '../../../interfaces/thesis-work.interface';
import { CorrectedDelivery } from '../../../interfaces/corrected-delivery.interface';
import { FileDocument } from '../../../../../core/interfaces/file-document.interface';
import { stateList } from '../../../../../core/enums/state.enum';
import { UserRoleType } from '../../../../../core/enums/user-role-type.enum';
import { CorrectedDeliveryTableRow } from '../models/corrected-documents-page.model';
import { formatThesisDate } from '../../../helpers/thesis-date.helper';

/** Fachada de los documentos corregidos de la sustentación. */
@Injectable({ providedIn: 'root' })
export class CorrectedDocumentsFacadeService {
  private readonly authService = inject(AuthService);
  private readonly participants = inject(ThesisParticipantsFormatterService);
  private readonly downloadService = inject(FileDownloadService);
  private readonly notificationService = inject(NotificationService);

  /** Trabajo por id en la lista dada, o null. */
  findThesisWork(id: string | null, allThesisWorks: ThesisWork[]): ThesisWork | null {
    if (!id) return null;
    return allThesisWorks.find(thesisWork => thesisWork.thesisWorkId === id) ?? null;
  }

  /** @returns true si el usuario es el director del trabajo o el administrador */
  isDirector(thesisWork: ThesisWork | null): boolean {
    if (this.isAdmin()) return true;
    const user = this.authService.currentUser();
    return thesisWork?.preliminaryDraftData?.proposalData?.director?.id === user?.id;
  }

  /** true si el usuario es el jurado coordinador de la sesión actual (verifica los ajustes) o el administrador. */
  isJuror(thesisWork: ThesisWork | null): boolean {
    if (this.isAdmin()) return true;
    const user = this.authService.currentUser();
    return !!user && thesisWork?.sustentation?.coordinatorId === user.id;
  }

  private isAdmin(): boolean {
    return this.authService.hasAnyRole([UserRoleType.ADMINISTRADOR]);
  }

  /** El director radica los ajustes mientras la sustentación está aprobada con observaciones (10 días hábiles). */
  canDirectorUpload(thesisWork: ThesisWork | null, isDirector: boolean, isArchived: boolean): boolean {
    return !isArchived && isDirector && thesisWork?.sustentation?.state === 'EN_AJUSTES';
  }

  /** El jurado coordinador verifica los ajustes radicados. */
  canJurorEvaluate(thesisWork: ThesisWork | null, isJuror: boolean, isArchived: boolean): boolean {
    return !isArchived && isJuror && thesisWork?.sustentation?.state === 'AJUSTES_RADICADOS';
  }

  /** Ajustes radicados como filas de la tabla. */
  buildTableData(thesisWork: ThesisWork | null): CorrectedDeliveryTableRow[] {
    if (!thesisWork?.correctedDeliveries) return [];
    return thesisWork.correctedDeliveries.map((delivery, index) => ({
      id: delivery.id,
      name: `Ajustes radicados ${index + 1}`,
      date: delivery.uploadDate instanceof Date ? formatThesisDate(delivery.uploadDate) : delivery.uploadDate ?? 'Sin fecha',
      status: delivery.status ?? delivery.monograph?.status ?? stateList.EN_REVISION,
      allowedActions: ['view-details'],
      rawDelivery: delivery
    }));
  }

  /** Nombres de los documentos de una entrega de ajustes. */
  getDeliveryDocumentNames(delivery: CorrectedDelivery | null): string[] {
    if (!delivery) return [];
    const docs: string[] = [];
    if (delivery.monograph?.name) docs.push(delivery.monograph.name);
    if (delivery.annexes?.name)   docs.push(delivery.annexes.name);
    return docs;
  }

  /** Nombres de los estudiantes del trabajo. */
  getStudentName(thesisWork: ThesisWork | null): string {
    return this.participants.getStudentNames(thesisWork);
  }

  /** Nombre del director. */
  getDirectorName(thesisWork: ThesisWork | null): string {
    return this.participants.getDirectorName(thesisWork);
  }

  /** Nombre del codirector, o vacío si no tiene. */
  getCodirectorName(thesisWork: ThesisWork | null): string | undefined {
    return this.participants.getCodirectorName(thesisWork) || undefined;
  }

  /** Nombre del asesor, o vacío si no tiene. */
  getAdvisorName(thesisWork: ThesisWork | null): string | undefined {
    return this.participants.getAdvisorName(thesisWork) || undefined;
  }

  /** Descarga un documento de la entrega por su nombre. */
  async downloadDocumentByName(delivery: CorrectedDelivery | null, fileName: string): Promise<void> {
    if (!delivery) return;

    let target: FileDocument | undefined;

    if (delivery.monograph?.name === fileName) {
      target = delivery.monograph;
    } else if (delivery.annexes?.name === fileName) {
      target = delivery.annexes;
    }

    if (target) {
      await this.downloadDocument(target);
    }
  }

  private async downloadDocument(document: FileDocument): Promise<void> {
    if (!document.url) {
      this.showNotification('Error de descarga', 'No existe un enlace de descarga válido para este archivo.', NotificationType.ERROR);
      return;
    }
    try {
      await this.downloadService.download(document.url, `${document.name}.pdf`);
    } catch (err) {
      console.error(`Error al descargar el documento ${document.name}:`, err);
      this.showNotification('Error de descarga', `No se pudo descargar ${document.name}. Intente más tarde.`, NotificationType.ERROR);
    }
  }

  /** Muestra el aviso «Error de navegación». */
  showNavigationError(): void {
    this.showNotification('Error de navegación', 'No se pudo identificar el código del trabajo de grado actual.', NotificationType.ERROR);
  }

  private showNotification(title: string, message: string, type: NotificationType): void {
    this.notificationService.show({ title, message, type });
  }
}
