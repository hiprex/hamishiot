import {
  ConnectionSettings,
  DataSourceKind,
  Player,
  RulesPayload,
  SavedLineup,
  UNTAGGED_TEAM_BUCKET,
} from '../types/basketball';
import { getPlayerTeams } from './normalize';

const STORAGE_KEYS = {
  connection: 'hamishiot_connection_v1',
  savedLineups: 'hamishiot_saved_lineups_v1',
  dataset: 'hamishiot_dataset_v1',
  attendance: 'hamishiot_attendance_v1',
  selectedTeam: 'hamishiot_selected_team_v1',
  uiSettings: 'hamishiot_ui_settings_v1',
};

export function loadSelectedTeam(): string {
  try {
    const saved = (localStorage.getItem(STORAGE_KEYS.selectedTeam) || '').trim();
    return saved === UNTAGGED_TEAM_BUCKET ? '' : saved;
  } catch {
    return '';
  }
}

export function saveSelectedTeam(team: string): void {
  try {
    const trimmed = team.trim();
    if (trimmed) {
      localStorage.setItem(STORAGE_KEYS.selectedTeam, trimmed);
    } else {
      localStorage.removeItem(STORAGE_KEYS.selectedTeam);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function loadShowCourtTab(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.uiSettings);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { showCourtTab?: unknown };
    return typeof parsed.showCourtTab === 'boolean' ? parsed.showCourtTab : false;
  } catch {
    return false;
  }
}

export function saveShowCourtTab(showCourtTab: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEYS.uiSettings, JSON.stringify({ showCourtTab }));
  } catch {
    // Ignore storage quota errors
  }
}

export type AttendanceOverridesByTeam = Record<string, Record<string, boolean>>;

export function loadAttendanceOverrides(): AttendanceOverridesByTeam {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.attendance);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as AttendanceOverridesByTeam)
      : {};
  } catch {
    return {};
  }
}

export function saveAttendanceOverrides(overrides: AttendanceOverridesByTeam): void {
  try {
    localStorage.setItem(STORAGE_KEYS.attendance, JSON.stringify(overrides));
  } catch {
    // Ignore storage quota errors
  }
}

export interface StoredDataset {
  players: Player[];
  rules: RulesPayload;
  selectedTeam: string;
  serverTeams?: string[];
  generatedAt: string;
  sourceKind: DataSourceKind;
  sourceLabel: string;
}

const PREVIOUS_ENDPOINT_URLS = new Set([
  'https://script.google.com/macros/s/AKfycbynfm6x1gtCKvUymWNKRKFxP4rToWEaaN6vuT4v-44UWBJJjQPQtdO3CNqZHxh8NygF/exec',
  'https://script.google.com/macros/s/AKfycbwFsDyePL8dotA5n62iWgtHm0igM-nTF9Z9-_rVQVgoiw5JFo94S1ggu8oaVOwGm3LX/exec',
  'https://script.google.com/macros/s/AKfycbxaSucNYUNPOegEfrV2e5AtL_GaIv9N-koNFACpkyewHYxNPaul2quXOGaQqtBI5-Cv/exec',
  'https://script.google.com/macros/s/AKfycbzZKD81hHpJR1PojCf9b_cbx3e3_SAD9MWDBp7Fg3Hequ_cn23iyFhu3GhaMk3x-ns/exec',
  'https://script.google.com/macros/s/AKfycbyoJJeh-KbziswW1fcfgE_TjMUbQjt5SmOw_-DSo0NV9cB93q_Kk6-Dvi4MLDwKfuSf/exec',
]);

export const DEFAULT_ENDPOINT_URL =
  'https://script.google.com/macros/s/AKfycby2L8wzinByso3DeIOznuGvDGse_M3fpWSFiwCpcU-tPBKm2AF8zmXzj4OnmC5E1YsC/exec';

export function loadConnectionSettings(): ConnectionSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.connection);
    if (!raw) return { endpointUrl: DEFAULT_ENDPOINT_URL, token: '', rememberToken: false };
    const parsed = JSON.parse(raw) as Partial<ConnectionSettings>;
    const savedUrl = typeof parsed.endpointUrl === 'string' ? parsed.endpointUrl.trim() : '';
    const resolvedUrl =
      !savedUrl || PREVIOUS_ENDPOINT_URLS.has(savedUrl) ? DEFAULT_ENDPOINT_URL : savedUrl;
    return {
      endpointUrl: resolvedUrl,
      token: parsed.rememberToken && typeof parsed.token === 'string' ? parsed.token : '',
      rememberToken: Boolean(parsed.rememberToken),
    };
  } catch {
    return { endpointUrl: DEFAULT_ENDPOINT_URL, token: '', rememberToken: false };
  }
}

export function saveConnectionSettings(settings: ConnectionSettings): void {
  try {
    localStorage.setItem(
      STORAGE_KEYS.connection,
      JSON.stringify({
        endpointUrl: settings.endpointUrl.trim(),
        token: settings.rememberToken ? settings.token : '',
        rememberToken: settings.rememberToken,
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function clearConnectionSettings(): void {
  try {
    localStorage.removeItem(STORAGE_KEYS.connection);
  } catch {
    // Ignore
  }
}

export function loadSavedLineups(): SavedLineup[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.savedLineups);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveSavedLineups(lineups: SavedLineup[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.savedLineups, JSON.stringify(lineups));
  } catch {
    // Ignore
  }
}

export function loadStoredDataset(): StoredDataset | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.dataset);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredDataset;
    if (!Array.isArray(parsed.players) || parsed.players.length === 0) return null;
    const taggedPlayers = parsed.players.filter((p) => getPlayerTeams(p).length > 0);
    if (taggedPlayers.length === 0) return null;
    const cleanSelectedTeam =
      parsed.selectedTeam?.trim() === UNTAGGED_TEAM_BUCKET ? '' : parsed.selectedTeam;
    return {
      ...parsed,
      players: taggedPlayers,
      selectedTeam: cleanSelectedTeam,
    };
  } catch {
    return null;
  }
}

export function saveStoredDataset(dataset: StoredDataset): void {
  try {
    localStorage.setItem(STORAGE_KEYS.dataset, JSON.stringify(dataset));
  } catch {
    // Ignore
  }
}

export function clearStoredDataset(): void {
  try {
    localStorage.removeItem(STORAGE_KEYS.dataset);
  } catch {
    // Ignore
  }
}
