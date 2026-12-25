import { LogligTeamMapping } from '../types/basketball';

export const LOGLIG_TEAM_MAPPINGS: LogligTeamMapping[] = [
  {
    appTeamName: 'לאומית א',
    teamId: 676,
    leagueId: 15752,
    seasonId: 1795,
    unionId: 31,
    logligName: 'בית הלוחם ירושלים',
    leagueLabel: 'ליגה לאומית א׳',
  },
  {
    appTeamName: 'לאומית ב ותיקים',
    teamId: 684,
    leagueId: 15753,
    seasonId: 1795,
    unionId: 31,
    logligName: 'בית הלוחם ירושלים',
    leagueLabel: 'ליגה לאומית ב׳',
  },
  {
    appTeamName: 'לאומית ב צעירים',
    teamId: 39471,
    leagueId: 15753,
    seasonId: 1795,
    unionId: 31,
    logligName: 'ב.הלוחם ים - שומר החומות',
    leagueLabel: 'ליגה לאומית ב׳',
  },
];

function normalizeTeamMatchKey(name: string): string {
  return name
    .trim()
    .replace(/['"׳״\-–—]/g, ' ')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function resolveLogligMappingForTeam(teamName: string): LogligTeamMapping | null {
  const trimmed = teamName.trim();
  if (!trimmed) return null;

  const exact = LOGLIG_TEAM_MAPPINGS.find((m) => m.appTeamName === trimmed);
  if (exact) return exact;

  const normalized = normalizeTeamMatchKey(trimmed);
  const byNorm = LOGLIG_TEAM_MAPPINGS.find(
    (m) => normalizeTeamMatchKey(m.appTeamName) === normalized
  );
  if (byNorm) return byNorm;

  if (normalized.includes('לאומית א')) {
    return LOGLIG_TEAM_MAPPINGS[0];
  }
  if (normalized.includes('ותיקים')) {
    return LOGLIG_TEAM_MAPPINGS[1];
  }
  if (normalized.includes('צעירים') || normalized.includes('שומר') || normalized.includes('שומרי')) {
    return LOGLIG_TEAM_MAPPINGS[2];
  }

  return null;
}
