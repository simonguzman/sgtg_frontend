import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { ProposalEditFacadeService } from './proposal-edit-facade.service';
import { ProposalService } from '../../../services/proposal.service';
import { AuthService } from '../../../../../core/services/auth/auth.service';
import { NotificationService } from '../../../../../shared/components/notifications/services/notification.service';
import { Proposal } from '../../../interfaces/proposal.interface';
import { stateList } from '../../../../../core/enums/state.enum';
import { NotificationType } from '../../../../../shared/components/notifications/models/notification.model';

describe('ProposalEditFacadeService', () => {
  let service: ProposalEditFacadeService;
  let mockProposalService: { getProposalById: jest.Mock; validateProposalRules: jest.Mock; updateProposal: jest.Mock };
  let mockAuthService: { currentUser: jest.Mock; hasAnyRole: jest.Mock };
  let mockNotificationService: { show: jest.Mock };
  const mockUser = { id: 'user-123' };
  const mockProposal = { id: 'prop-1', director: { id: 'user-123' } } as unknown as Proposal;
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    mockProposalService = {
      getProposalById: jest.fn(),
      validateProposalRules: jest.fn(),
      updateProposal: jest.fn(),
    };
    mockAuthService = {
      currentUser: jest.fn().mockReturnValue(mockUser),
      hasAnyRole: jest.fn(),
    };
    mockNotificationService = {
      show: jest.fn(),
    };
    TestBed.configureTestingModule({
      providers: [
        ProposalEditFacadeService,
        { provide: ProposalService, useValue: mockProposalService as unknown as ProposalService },
        { provide: AuthService, useValue: mockAuthService as unknown as AuthService },
        { provide: NotificationService, useValue: mockNotificationService as unknown as NotificationService },
      ],
    });
    service = TestBed.inject(ProposalEditFacadeService);
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });
  describe('loadAndAuthorize', () => {
    it('debe emitir onAuthorized si el usuario es el director (Owner)', () => {
      mockProposalService.getProposalById.mockReturnValue(of(mockProposal));
      mockAuthService.hasAnyRole.mockReturnValue(false);
      const onAuthorized = jest.fn();
      service.loadAndAuthorize('prop-1', onAuthorized, jest.fn(), jest.fn());
      expect(onAuthorized).toHaveBeenCalledWith(mockProposal);
      expect(mockNotificationService.show).not.toHaveBeenCalled();
    });
    it('debe emitir onAuthorized tras un concepto no pertinente del Comité', () => {
      const noAprobada = { ...mockProposal, state: stateList.NO_PERTINENTE, documents: [{ id: 'd1' }] } as unknown as Proposal;
      mockProposalService.getProposalById.mockReturnValue(of(noAprobada));
      const onAuthorized = jest.fn();
      service.loadAndAuthorize('prop-1', onAuthorized, jest.fn(), jest.fn());
      expect(onAuthorized).toHaveBeenCalledWith(noAprobada);
    });
    it('debe emitir onForbidden si la propuesta ya está radicada y en revisión', () => {
      const radicada = { ...mockProposal, state: stateList.EN_REVISION, documents: [{ id: 'd1' }] } as unknown as Proposal;
      mockProposalService.getProposalById.mockReturnValue(of(radicada));
      const onForbidden = jest.fn();
      service.loadAndAuthorize('prop-1', jest.fn(), onForbidden, jest.fn());
      expect(onForbidden).toHaveBeenCalled();
      expect(mockNotificationService.show).toHaveBeenCalledWith(
        expect.objectContaining({ type: NotificationType.ERROR, title: 'Edición no permitida' })
      );
    });
    it('el administrador no recibe el aviso de que solo el director corrige la propuesta', () => {
      const otherProposal = { id: 'prop-1', director: { id: 'other-user' } } as unknown as Proposal;
      mockProposalService.getProposalById.mockReturnValue(of(otherProposal));
      mockAuthService.hasAnyRole.mockReturnValue(true);
      service.loadAndAuthorize('prop-1', jest.fn(), jest.fn(), jest.fn());
      expect(mockNotificationService.show).not.toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Acceso restringido' })
      );
    });
    it('debe emitir onForbidden y mostrar error si no es el director', () => {
      const otherProposal = { id: 'prop-1', director: { id: 'other-user' } } as unknown as Proposal;
      mockProposalService.getProposalById.mockReturnValue(of(otherProposal));
      mockAuthService.hasAnyRole.mockReturnValue(false);
      const onForbidden = jest.fn();
      service.loadAndAuthorize('prop-1', jest.fn(), onForbidden, jest.fn());
      expect(onForbidden).toHaveBeenCalled();
      expect(mockNotificationService.show).toHaveBeenCalledWith(
        expect.objectContaining({ type: NotificationType.ERROR, title: 'Acceso restringido' })
      );
    });
    it('debe emitir onNotFound si la propuesta no existe', () => {
      mockProposalService.getProposalById.mockReturnValue(of(null));
      const onNotFound = jest.fn();
      service.loadAndAuthorize('prop-1', jest.fn(), jest.fn(), onNotFound);
      expect(onNotFound).toHaveBeenCalled();
      expect(mockNotificationService.show).toHaveBeenCalledWith(
        expect.objectContaining({ type: NotificationType.ERROR, title: 'Atención' })
      );
    });
  });
  describe('saveUpdate', () => {
    it('debe ejecutar onSuccess en actualización exitosa', () => {
      mockProposalService.updateProposal.mockReturnValue(of({}));
      const onSuccess = jest.fn();
      service.saveUpdate('1', mockProposal, onSuccess, jest.fn());
      expect(mockNotificationService.show).toHaveBeenCalledWith(expect.objectContaining({ type: NotificationType.INFO }));
      expect(mockNotificationService.show).toHaveBeenCalledWith(expect.objectContaining({ type: NotificationType.CONFIRMATION }));
      expect(onSuccess).toHaveBeenCalled();
    });
    it('debe ejecutar onError si la actualización falla', () => {
      mockProposalService.updateProposal.mockReturnValue(throwError(() => new Error('Simulated Error')));
      const onError = jest.fn();
      service.saveUpdate('1', mockProposal, jest.fn(), onError);
      expect(mockNotificationService.show).toHaveBeenCalledWith(expect.objectContaining({ type: NotificationType.ERROR }));
      expect(onError).toHaveBeenCalled();
    });
  });
});
