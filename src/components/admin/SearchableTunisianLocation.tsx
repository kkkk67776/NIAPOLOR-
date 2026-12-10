import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, MapPin, Search, Check } from 'lucide-react';
import {
  getDelegationsForGovernorate,
  getGovernorateById,
  TUNISIAN_GOVERNORATES,
} from '../../data/governorates';

interface SearchableTunisianLocationProps {
  governorate: string;
  delegation: string;
  onChange: (next: { governorate: string; delegation: string }) => void;
  govLabel?: string;
  delegationLabel?: string;
  required?: boolean;
}

export const SearchableTunisianLocation: React.FC<SearchableTunisianLocationProps> = ({
  governorate,
  delegation,
  onChange,
  govLabel = 'الولاية *',
  delegationLabel = 'المعتمدية',
  required = true,
}) => {
  const [govOpen, setGovOpen] = useState(false);
  const [govQuery, setGovQuery] = useState('');
  const [delOpen, setDelOpen] = useState(false);
  const [delQuery, setDelQuery] = useState('');

  const govRef = useRef<HTMLDivElement>(null);
  const delRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (govRef.current && !govRef.current.contains(e.target as Node)) {
        setGovOpen(false);
      }
      if (delRef.current && !delRef.current.contains(e.target as Node)) {
        setDelOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const selectedGovObj = useMemo(() => getGovernorateById(governorate), [governorate]);
  const availableDelegations = useMemo(
    () => getDelegationsForGovernorate(governorate),
    [governorate]
  );

  const filteredGovs = useMemo(() => {
    const q = govQuery.trim().toLowerCase();
    if (!q) return TUNISIAN_GOVERNORATES;
    return TUNISIAN_GOVERNORATES.filter(
      (g) =>
        g.nameAr.toLowerCase().includes(q) ||
        g.nameFr.toLowerCase().includes(q) ||
        g.nameEn.toLowerCase().includes(q) ||
        g.id.toLowerCase().includes(q)
    );
  }, [govQuery]);

  const filteredDelegations = useMemo(() => {
    const q = delQuery.trim().toLowerCase();
    if (!q) return availableDelegations;
    return availableDelegations.filter((d) => d.toLowerCase().includes(q));
  }, [availableDelegations, delQuery]);

  const handleSelectGov = (nextGovId: string) => {
    const nextDels = getDelegationsForGovernorate(nextGovId);
    const keepDel = nextDels.includes(delegation) ? delegation : nextDels[0] || '';
    onChange({ governorate: nextGovId, delegation: keepDel });
    setGovOpen(false);
    setGovQuery('');
    setDelQuery('');
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
      {/* Searchable Governorate Picker */}
      <div className="space-y-1 relative" ref={govRef}>
        <label className="text-xs font-bold block">{govLabel}</label>
        <button
          type="button"
          onClick={() => {
            setGovOpen((prev) => !prev);
            setDelOpen(false);
          }}
          aria-expanded={govOpen}
          className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3] font-bold flex items-center justify-between gap-2 cursor-pointer hover:border-[#FF6B00] transition-colors"
        >
          <span className="flex items-center gap-1.5 truncate">
            <MapPin className="w-3.5 h-3.5 text-[#FF6B00] shrink-0" />
            <span className="truncate">
              {selectedGovObj
                ? `${selectedGovObj.nameAr} (${selectedGovObj.nameFr})`
                : governorate || (required ? 'اختر الولاية...' : 'غير محددة')}
            </span>
          </span>
          <ChevronDown className="w-3.5 h-3.5 text-[#7A756D] shrink-0" />
        </button>

        {govOpen && (
          <div className="absolute z-50 mt-1 w-full rounded-2xl bg-white dark:bg-[#18181D] border border-[#D6D0C4] dark:border-[#32323C] shadow-xl overflow-hidden">
            <div className="p-2 border-b border-[#E6E2D8] dark:border-[#23232A] flex items-center gap-1.5 bg-[#FAF9F7] dark:bg-[#141418]">
              <Search className="w-3.5 h-3.5 text-[#7A756D] shrink-0" />
              <input
                type="text"
                autoFocus
                value={govQuery}
                onChange={(e) => setGovQuery(e.target.value)}
                placeholder="ابحث عن الولاية (عربي / FR)..."
                className="w-full text-xs bg-transparent outline-none text-[#111113] dark:text-[#F7F6F3]"
              />
            </div>
            <div className="max-h-48 overflow-y-auto p-1">
              {filteredGovs.length === 0 ? (
                <div className="p-2.5 text-[11px] text-center text-[#7A756D] dark:text-[#8E8980]">
                  لا توجد ولاية مطابقة
                </div>
              ) : (
                filteredGovs.map((g) => {
                  const isSel = g.id === governorate;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => handleSelectGov(g.id)}
                      className={`w-full text-right px-2.5 py-1.5 rounded-xl text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        isSel
                          ? 'bg-[#FF6B00]/15 text-[#FF6B00] font-black'
                          : 'hover:bg-[#F3F1EC] dark:hover:bg-[#23232C] text-[#111113] dark:text-[#F7F6F3] font-semibold'
                      }`}
                    >
                      <span className="truncate">
                        {g.nameAr} — <span className="opacity-70">{g.nameFr}</span>
                      </span>
                      {isSel && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

      {/* Searchable Delegation Picker */}
      <div className="space-y-1 relative" ref={delRef}>
        <label className="text-xs font-bold block">{delegationLabel}</label>
        <button
          type="button"
          disabled={availableDelegations.length === 0}
          onClick={() => {
            setDelOpen((prev) => !prev);
            setGovOpen(false);
          }}
          aria-expanded={delOpen}
          className="w-full text-xs p-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418] text-[#111113] dark:text-[#F7F6F3] font-bold flex items-center justify-between gap-2 cursor-pointer hover:border-[#FF6B00] transition-colors disabled:opacity-50"
        >
          <span className="truncate">
            {delegation || (availableDelegations.length > 0 ? 'اختر المعتمدية...' : 'اختر الولاية أولاً')}
          </span>
          <ChevronDown className="w-3.5 h-3.5 text-[#7A756D] shrink-0" />
        </button>

        {delOpen && availableDelegations.length > 0 && (
          <div className="absolute z-50 mt-1 w-full rounded-2xl bg-white dark:bg-[#18181D] border border-[#D6D0C4] dark:border-[#32323C] shadow-xl overflow-hidden">
            <div className="p-2 border-b border-[#E6E2D8] dark:border-[#23232A] flex items-center gap-1.5 bg-[#FAF9F7] dark:bg-[#141418]">
              <Search className="w-3.5 h-3.5 text-[#7A756D] shrink-0" />
              <input
                type="text"
                autoFocus
                value={delQuery}
                onChange={(e) => setDelQuery(e.target.value)}
                placeholder="ابحث عن المعتمدية..."
                className="w-full text-xs bg-transparent outline-none text-[#111113] dark:text-[#F7F6F3]"
              />
            </div>
            <div className="max-h-48 overflow-y-auto p-1">
              {filteredDelegations.length === 0 ? (
                <div className="p-2.5 text-[11px] text-center text-[#7A756D] dark:text-[#8E8980]">
                  لا توجد معتمدية مطابقة
                </div>
              ) : (
                filteredDelegations.map((del) => {
                  const isSel = del === delegation;
                  return (
                    <button
                      key={del}
                      type="button"
                      onClick={() => {
                        onChange({ governorate, delegation: del });
                        setDelOpen(false);
                        setDelQuery('');
                      }}
                      className={`w-full text-right px-2.5 py-1.5 rounded-xl text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        isSel
                          ? 'bg-[#FF6B00]/15 text-[#FF6B00] font-black'
                          : 'hover:bg-[#F3F1EC] dark:hover:bg-[#23232C] text-[#111113] dark:text-[#F7F6F3] font-semibold'
                      }`}
                    >
                      <span className="truncate">{del}</span>
                      {isSel && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
