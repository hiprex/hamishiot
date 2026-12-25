import React from 'react';
import { ActiveRuleConfig, LeagueId } from '../types/basketball';
import { getLeagueLabel } from '../utils/lineupEngine';
import { formatPts } from '../utils/normalize';

interface LeagueRulesCardProps {
  selectedTeam: string;
  activeLeague: LeagueId;
  activeRules: ActiveRuleConfig;
}

export const LeagueRulesCard: React.FC<LeagueRulesCardProps> = ({
  selectedTeam,
  activeLeague,
  activeRules,
}) => {
  const leagueLabel = getLeagueLabel(activeLeague);

  return (
    <section className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="text-xs font-medium text-[#5B6472]">חוקי ליגה לקבוצה זו</div>
          <div className="text-sm font-bold text-[#14181F]">{leagueLabel}</div>
        </div>
      </div>

      <div className="pt-3 border-t border-[#ECEAE4] flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#5B6472]">
        <span className="font-bold text-[#14181F]">
          אילוצי {selectedTeam} ({leagueLabel}):
        </span>
        <span>
          ניקוד בסיס:{' '}
          <strong className="font-mono tabular-nums text-[#14181F]">
            {formatPts(activeRules.baseMaxPoints)}
          </strong>
        </span>
        <span aria-hidden="true" className="text-[#D5D1C8]">·</span>
        <span>
          תקרה עם הנחות:{' '}
          <strong className="font-mono tabular-nums text-[#14181F]">
            {formatPts(activeRules.regularMaxPoints)}
          </strong>
        </span>
        <span aria-hidden="true" className="text-[#D5D1C8]">·</span>
        <span>
          תקרה עם שחקנית:{' '}
          <strong className="font-mono tabular-nums text-[#14181F]">
            {formatPts(activeRules.newFemaleMaxPoints)}
          </strong>
        </span>
        <span aria-hidden="true" className="text-[#D5D1C8]">·</span>
        <span>
          מקס׳ ללא סיווג:{' '}
          <strong className="font-mono tabular-nums text-[#14181F]">
            {activeRules.maxUnclassified}
          </strong>
        </span>
      </div>
    </section>
  );
};
