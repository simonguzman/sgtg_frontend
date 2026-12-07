import { stateList } from '../../../../../core/enums/state.enum';
import { Injectable } from '@angular/core';
import { Proposal } from '../../../interfaces/proposal.interface';
import { ProposalTableRow } from '../models/proposal-page.model';
import { User } from '../../../../users/interfaces/user.interface';
import { propuestaEditable } from '../../../services/proposal-rules.service';
import { getSingleEvaluationDeadlineLabel } from '../../../../history/helpers/deadline-status-label.helper';

/**
 * Convierte las propuestas en filas de la tabla con sus acciones: solo el director corrige su propuesta,
 * cuando el estado lo permite, y la anula antes de la aprobación del Consejo. El plazo se toma de la decisión
 * más reciente del Comité.
 */
@Injectable({ providedIn: 'root' })
export class ProposalMapperService {
  /**
   * @param annullable true si el trabajo está en una etapa en la que se puede anular; sin el dato del backend, mientras
   *        la propuesta no sea pertinente
   * @param isAdmin true si el usuario es el administrador, que ve las mismas acciones que el director
   */
  public mapProposalToTable(
    proposal: Proposal,
    currentUserId: string | undefined,
    annullable = proposal.state !== stateList.PERTINENTE,
    isAdmin = false
  ): ProposalTableRow {
    const isOwnerOrAdmin = isAdmin || proposal.director?.id === currentUserId;
    const canEdit = isOwnerOrAdmin && propuestaEditable(proposal);
    return {
      id: proposal.id,
      title: proposal.title,
      modality: proposal.modality,
      description: proposal.description,
      state: proposal.state,
      deadlineStatus: getSingleEvaluationDeadlineLabel(
        proposal.state,
        proposal.evaluationRemainingDays,
        proposal.evaluations?.[proposal.evaluations.length - 1]
      ),
      hiddenParticipants: this.buildHiddenParticipants(proposal),
      allowedActions: [
        'ver descripcion', 'ver',
        ...(canEdit ? ['editar'] : []),
        ...(isOwnerOrAdmin && annullable ? ['anular'] : [])
      ]
    };
  }

  private buildHiddenParticipants(proposal: Proposal): string {
    return [proposal.director, proposal.codirector, proposal.advisor, ...(proposal.authors || [])]
      .filter((user): user is User => !!user && typeof user === 'object')
      .map(user => `${user.firstName || ''} ${user.lastName || ''}`.trim())
      .join(' ');
  }
}
