import type { CandidateStage, UserRole } from "../types/api";

export interface RoleCapabilities {
  isViewer: boolean;
  isAdmin: boolean;
  canWritePipeline: boolean;
  canDropCandidate: boolean;
  canCreateRing: boolean;
  canApproveRing: boolean;
  canEditScoresAndKnockouts: boolean;
  canWaiveKnockout: boolean;
  canRejectOrReopen: boolean;
  canEditTss: boolean;
  canEditContracts: boolean;
  canEditPermits: boolean;
  canUploadMedia: boolean;
  canDeleteMedia: boolean;
  canGraduateNtp: boolean;
  canTransitionTo: (target: CandidateStage) => boolean;
}

const STAGE_TRANSITION_ROLES: Record<CandidateStage, UserRole[]> = {
  DRAFT_INTAKE: ["ADMIN", "ACQUISITION_MGR"],
  KNOCKOUT_REVIEW: ["ADMIN", "ACQUISITION_MGR"],
  SCORING_FIRST_VISIT: ["ADMIN", "ACQUISITION_MGR"],
  SHORTLISTED: ["ADMIN", "ACQUISITION_MGR"],
  LOI_SIGNED: ["ADMIN", "ACQUISITION_MGR"],
  SITE_LOCKED_4A: ["ADMIN", "ACQUISITION_MGR", "LEGAL"],
  RTB_NTP_4B: ["ADMIN"],
  GRADUATED_TO_INVENTORY: ["ADMIN"],
  RESERVE_BACKUP: ["ADMIN", "ACQUISITION_MGR"],
  REJECTED_GRAVEYARD: ["ADMIN", "ACQUISITION_MGR"],
};

export function getCapabilities(role: UserRole | undefined | null): RoleCapabilities {
  if (!role || role === "VIEWER") {
    return {
      isViewer: true,
      isAdmin: false,
      canWritePipeline: false,
      canDropCandidate: false,
      canCreateRing: false,
      canApproveRing: false,
      canEditScoresAndKnockouts: false,
      canWaiveKnockout: false,
      canRejectOrReopen: false,
      canEditTss: false,
      canEditContracts: false,
      canEditPermits: false,
      canUploadMedia: false,
      canDeleteMedia: false,
      canGraduateNtp: false,
      canTransitionTo: () => false,
    };
  }

  const isAdmin = role === "ADMIN";
  const canWritePipeline = role === "ADMIN" || role === "ACQUISITION_MGR";
  const canDropCandidate = role === "ADMIN" || role === "ACQUISITION_MGR" || role === "FIELD_SCOUT";
  const canEditScoresAndKnockouts =
    role === "ADMIN" || role === "ACQUISITION_MGR" || role === "ENGINEER" || role === "LEGAL";
  const canEditTss = role === "ADMIN" || role === "ENGINEER";
  const canEditContracts = role === "ADMIN" || role === "LEGAL" || role === "ACQUISITION_MGR";
  const canEditPermits =
    role === "ADMIN" || role === "LEGAL" || role === "ACQUISITION_MGR" || role === "ENGINEER";
  const canUploadMedia =
    role === "ADMIN" ||
    role === "ACQUISITION_MGR" ||
    role === "FIELD_SCOUT" ||
    role === "ENGINEER" ||
    role === "LEGAL";
  const canDeleteMedia =
    role === "ADMIN" || role === "ACQUISITION_MGR" || role === "ENGINEER" || role === "LEGAL";

  return {
    isViewer: false,
    isAdmin,
    canWritePipeline,
    canDropCandidate,
    canCreateRing: canWritePipeline,
    canApproveRing: isAdmin,
    canEditScoresAndKnockouts,
    canWaiveKnockout: isAdmin,
    canRejectOrReopen: canWritePipeline,
    canEditTss,
    canEditContracts,
    canEditPermits,
    canUploadMedia,
    canDeleteMedia,
    canGraduateNtp: isAdmin,
    canTransitionTo: (target: CandidateStage) => STAGE_TRANSITION_ROLES[target].includes(role),
  };
}
