import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Check,
  Compass,
  Landmark,
  MapPin,
  Package,
  Sparkles,
  X,
} from 'lucide-react';
import {
  ANCIENT_CITIES,
  ANCIENT_CITY_MAP,
  getExhibitsForCity,
  MUSEUM_EXHIBITS,
} from '../data/ancientMuseumData';
import { COZY_ERRANDS, LANDMARKS } from '../data/efelerData';
import { DAILY_EVOLUTION_LOG, UPCOMING_EVOLUTION_IDEAS } from '../data/evolutionLog';
import { AncientCityId, ErrandDef, LandmarkDef } from '../types/game';
import {
  JOURNAL_CATEGORY_LABELS,
  JournalLandmarkCategory,
  LANDMARK_JOURNAL_META,
} from './journal/landmarkJournalMeta';
import { AncientCityPreviewArt, LandmarkPreviewArt } from './journal/LandmarkPreviewArt';

interface JournalModalProps {
  discoveredIds: string[];
  discoveredMuseumIds?: string[];
  completedErrandIds?: string[];
  activeErrand: ErrandDef | null;
  errandPickedUp: boolean;
  initialTab?: 'landmarks' | 'museum' | 'errands' | 'evolution';
  onSelectErrand: (errand: ErrandDef | null) => void;
  onNavigateToLandmark: (landmark: LandmarkDef) => void;
  onEnterAncientMuseum?: (cityId?: AncientCityId) => void;
  onClose: () => void;
}

type DiscoveryStatusFilter = 'all' | 'discovered' | 'pending';

const CATEGORY_ORDER: JournalLandmarkCategory[] = [
  'all',
  'plaza_mall',
  'historic',
  'ancient_museum',
  'park_campus',
];

export function JournalModal({
  discoveredIds,
  discoveredMuseumIds = [],
  completedErrandIds = [],
  activeErrand,
  errandPickedUp,
  initialTab = 'landmarks',
  onSelectErrand,
  onNavigateToLandmark,
  onEnterAncientMuseum,
  onClose,
}: JournalModalProps) {
  const [tab, setTab] = useState<'landmarks' | 'museum' | 'errands' | 'evolution'>(initialTab);
  const [selectedCategory, setSelectedCategory] = useState<JournalLandmarkCategory>('all');
  const [statusFilter, setStatusFilter] = useState<DiscoveryStatusFilter>('all');
  const [selectedCityFilter, setSelectedCityFilter] = useState<'all' | AncientCityId>('all');

  const discoveredSet = useMemo(() => new Set(discoveredIds), [discoveredIds]);

  const categoryCounts = useMemo(() => {
    const counts: Record<JournalLandmarkCategory, number> = {
      all: LANDMARKS.length,
      historic: 0,
      plaza_mall: 0,
      ancient_museum: 0,
      park_campus: 0,
    };
    for (const lm of LANDMARKS) {
      const cat = LANDMARK_JOURNAL_META[lm.id]?.category ?? 'historic';
      counts[cat] += 1;
    }
    return counts;
  }, []);

  const filteredLandmarks = useMemo(() => {
    return LANDMARKS.filter((lm) => {
      const cat = LANDMARK_JOURNAL_META[lm.id]?.category ?? 'historic';
      if (selectedCategory !== 'all' && cat !== selectedCategory) return false;
      const isFound = discoveredSet.has(lm.id);
      if (statusFilter === 'discovered' && !isFound) return false;
      if (statusFilter === 'pending' && isFound) return false;
      return true;
    });
  }, [selectedCategory, statusFilter, discoveredSet]);

  const validDiscoveredCount = useMemo(
    () => LANDMARKS.filter((lm) => discoveredSet.has(lm.id)).length,
    [discoveredSet]
  );
  const discoveryPct =
    LANDMARKS.length === 0 ? 0 : Math.round((validDiscoveredCount / LANDMARKS.length) * 100);

  const selectedCityDef =
    selectedCityFilter === 'all' ? null : ANCIENT_CITY_MAP.get(selectedCityFilter) ?? null;
  const filteredExhibits =
    selectedCityFilter === 'all' ? MUSEUM_EXHIBITS : getExhibitsForCity(selectedCityFilter);

  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#251A13]/65 backdrop-blur-[2px] p-3 sm:p-5 md:p-8">
      <div className="w-full max-w-4xl max-h-[90dvh] flex flex-col rounded-2xl bg-[#F6EFE2] border border-[#CBB694] text-[#2E2219] shadow-[0_24px_60px_rgba(32,21,12,0.34)] overflow-hidden">
        {/* Curatorial Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-7 sm:py-5 border-b border-[#CBB694]/70 bg-[#EFE4D0]">
          <div>
            <div className="text-[10px] uppercase tracking-[0.14em] text-[#8A6D50] font-semibold">
              Efeler Kent Arşivi &amp; Mimari Rehber
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[#2E2219] mt-0.5">
              Efeler Keşif Defteri
            </h2>
            <p className="text-xs text-[#6A523B] mt-1 font-medium font-mono-num">
              {validDiscoveredCount} / {LANDMARKS.length} mekan keşfedildi ·{' '}
              {discoveredMuseumIds.length} / {MUSEUM_EXHIBITS.length} antik müze eseri
            </p>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#E4D5BC] border border-[#CEBA99]/70">
              <button
                type="button"
                onClick={() => setTab('landmarks')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  tab === 'landmarks'
                    ? 'bg-[#C45842] text-[#FBF6EC] shadow-xs'
                    : 'text-[#5A4430] hover:text-[#2E2219] hover:bg-[#EFE4D0]/70'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Mekanlar &amp; Yapılar</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('museum')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  tab === 'museum'
                    ? 'bg-[#8F5624] text-[#FBF6EC] shadow-xs'
                    : 'text-[#5A4430] hover:text-[#2E2219] hover:bg-[#EFE4D0]/70'
                }`}
              >
                <Landmark className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Antik Müze</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('errands')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  tab === 'errands'
                    ? 'bg-[#C45842] text-[#FBF6EC] shadow-xs'
                    : 'text-[#5A4430] hover:text-[#2E2219] hover:bg-[#EFE4D0]/70'
                }`}
              >
                Sakin Görevler
              </button>
              <button
                type="button"
                onClick={() => setTab('evolution')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  tab === 'evolution'
                    ? 'bg-[#567948] text-[#FBF6EC] shadow-xs'
                    : 'text-[#5A4430] hover:text-[#2E2219] hover:bg-[#EFE4D0]/70'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Gelişim Günlüğü</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Defteri Kapat"
              className="p-2 rounded-lg text-[#6A523B] hover:text-[#2E2219] hover:bg-[#E4D5BC] transition-colors cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto efeler-scroll px-5 py-5 sm:px-7 sm:py-6 space-y-5">
          {tab === 'landmarks' ? (
            <div className="space-y-5">
              {/* Discovery Progress & Architectural Category Filter Strip */}
              <div className="rounded-xl bg-[#EFE4D0]/75 border border-[#D4C1A2] px-4 py-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-[#57422E] font-medium">
                    <span className="font-semibold text-[#2E2219]">Kent Keşif İlerlemesi</span>
                    {' · '}
                    <span className="font-mono-num">
                      {validDiscoveredCount}/{LANDMARKS.length} mekan (%{discoveryPct})
                    </span>
                  </div>

                  {/* Subtle status filter toggle */}
                  <div className="flex items-center gap-1 text-[11px]">
                    {(
                      [
                        ['all', 'Tümü'],
                        ['discovered', 'Keşfedilen'],
                        ['pending', 'Bekleyen'],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setStatusFilter(key)}
                        className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                          statusFilter === key
                            ? 'bg-[#2E2219] text-[#FBF6EC]'
                            : 'text-[#6A523B] hover:text-[#2E2219] hover:bg-[#E4D5BC]/80'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Hairline terracotta progress track */}
                <div className="h-1.5 w-full rounded-full bg-[#DFD0B5] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#C45842] transition-all duration-500"
                    style={{ width: `${discoveryPct}%` }}
                  />
                </div>

                {/* Category filter buttons */}
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {CATEGORY_ORDER.map((cat) => {
                    const active = selectedCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setSelectedCategory(cat)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          active
                            ? 'bg-[#C45842] text-[#FBF6EC]'
                            : 'bg-[#FBF6EC] text-[#57422E] border border-[#D4C1A2] hover:bg-[#EFE4D0]'
                        }`}
                      >
                        <span>{JOURNAL_CATEGORY_LABELS[cat]}</span>
                        <span
                          className={`font-mono-num text-[11px] ${
                            active ? 'text-[#FBF6EC]/85' : 'text-[#8A6D50]'
                          }`}
                        >
                          {categoryCounts[cat]}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Architectural Catalog Cards */}
              {LANDMARKS.length === 0 ? (
                <div className="rounded-xl border border-[#D4C1A2] bg-[#FBF6EC] px-6 py-10 text-center space-y-2.5">
                  <div className="text-[10px] uppercase tracking-[0.12em] text-[#8A6D50] font-semibold">
                    Yeni Mimari Koleksiyon
                  </div>
                  <p className="font-display text-base font-bold text-[#2E2219]">
                    Özel Keşif Mekanları Hazırlanıyor
                  </p>
                  <p className="text-xs text-[#6A523B] max-w-md mx-auto leading-relaxed">
                    İlk prototipten kalan eski mekanlar, yapılar ve NPC’ler temizlendi. Aydın
                    haritasında binalar tek tek özelleştirildikçe görsel kartları ve mimari notları
                    burada listelenecek.
                  </p>
                  <button
                    type="button"
                    onClick={() => setTab('museum')}
                    className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#8F5624] hover:bg-[#7A471D] text-[#FBF6EC] text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Landmark className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Antik Müze Koleksiyonuna Bak</span>
                  </button>
                </div>
              ) : filteredLandmarks.length === 0 ? (
                <div className="rounded-xl border border-[#D4C1A2] bg-[#FBF6EC] px-6 py-10 text-center space-y-2">
                  <p className="font-display text-base font-bold text-[#2E2219]">
                    Bu filtrede kayıtlı mekan bulunamadı
                  </p>
                  <p className="text-xs text-[#6A523B]">
                    Diğer kategorileri veya tüm keşif durumlarını seçerek Efeler mekanlarını
                    görüntüleyebilirsiniz.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCategory('all');
                      setStatusFilter('all');
                    }}
                    className="mt-2 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#C45842] text-[#FBF6EC] text-xs font-semibold cursor-pointer"
                  >
                    Filtreleri Temizle
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {filteredLandmarks.map((lm) => {
                    const isDiscovered = discoveredSet.has(lm.id);
                    const meta = LANDMARK_JOURNAL_META[lm.id];
                    const streetLocation = meta?.streetLocation ?? lm.district;
                    const typology = meta?.typology ?? lm.era;
                    const curatorialNote = meta?.curatorialNote ?? lm.summary;
                    const architecturalNote = meta?.architecturalNote ?? lm.architectureNote;

                    return (
                      <article
                        key={lm.id}
                        className="group flex flex-col justify-between rounded-xl bg-[#FBF6EC] border border-[#D4C1A2] hover:border-[#C45842]/60 transition-colors overflow-hidden shadow-xs"
                      >
                        <div>
                          {/* Bespoke Lo-Fi Architectural Elevation Frame */}
                          <div className="relative aspect-[16/9] w-full border-b border-[#D9C8AC] bg-[#EDE0C9] overflow-hidden">
                            <LandmarkPreviewArt
                              id={lm.id}
                              discovered={isDiscovered}
                              className="w-full h-full transition-transform duration-500 group-hover:scale-[1.02]"
                            />
                            {/* Clean bottom subtle paper gradient for legibility of caption bar */}
                            <div className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[#2E2219]/45 to-transparent pointer-events-none" />
                            <div className="absolute inset-x-3 bottom-2 flex items-center justify-between gap-2 text-[11px] text-[#FBF6EC] font-medium">
                              <span className="truncate drop-shadow-xs">{typology}</span>
                              <span className="font-mono-num opacity-90 shrink-0 drop-shadow-xs">
                                {lm.latLng[0].toFixed(4)}°K, {lm.latLng[1].toFixed(4)}°D
                              </span>
                            </div>
                          </div>

                          {/* Editorial Content */}
                          <div className="p-4 sm:p-5 space-y-3">
                            {/* Unboxed Metadata & Discovery Status */}
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="uppercase tracking-[0.06em] text-[#83684D] font-semibold truncate">
                                {lm.era}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 font-semibold shrink-0 ${
                                  isDiscovered ? 'text-[#466B3F]' : 'text-[#B84C2E]'
                                }`}
                              >
                                {isDiscovered ? (
                                  <>
                                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>Keşfedildi</span>
                                  </>
                                ) : (
                                  <>
                                    <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>Keşfedilmedi</span>
                                  </>
                                )}
                              </span>
                            </div>

                            {/* Title & Street / District Location */}
                            <div>
                              <h3 className="font-display text-[17px] font-bold tracking-tight text-[#2E2219] leading-snug">
                                {lm.name}
                              </h3>
                              <div className="flex items-start gap-1.5 mt-1.5 text-xs text-[#72573E] font-medium">
                                <MapPin
                                  className="w-3.5 h-3.5 text-[#C45842] shrink-0 mt-0.5"
                                  aria-hidden="true"
                                />
                                <span>{streetLocation}</span>
                              </div>
                            </div>

                            {/* Curatorial Summary */}
                            <p className="text-xs text-[#4A3828] leading-relaxed">
                              {curatorialNote}
                            </p>

                            {/* Architectural / Historical Field Note */}
                            <div className="pt-2.5 border-t border-[#E2D4BC] space-y-1">
                              <div className="text-[10px] uppercase tracking-[0.1em] text-[#8A6D50] font-semibold">
                                Mimari &amp; Tarihi Not
                              </div>
                              <p className="text-xs text-[#68523D] leading-relaxed">
                                {architecturalNote}
                              </p>
                            </div>
                          </div>
                        </div>

                        {/* Action Footer */}
                        <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5 bg-[#F4EAD8]/75 border-t border-[#DFD0B5]">
                          <span className="text-xs text-[#B54B34] font-semibold font-mono-num">
                            {isDiscovered
                              ? `Ziyaret Edildi · +${lm.rewardCoins} İncir`
                              : `+${lm.rewardCoins} İncir Puanı`}
                          </span>
                          <button
                            type="button"
                            onClick={() => onNavigateToLandmark(lm)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#EFE2CB] hover:bg-[#C45842] text-[#2E2219] hover:text-[#FBF6EC] border border-[#CBB694] hover:border-[#C45842] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <span>Yakınına Git</span>
                            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              {/* Ancient Cities Editorial Callout */}
              <div className="rounded-xl p-4 sm:p-5 bg-[#EFE4D0] border border-[#C6AC84] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-[11px] uppercase tracking-[0.08em] text-[#8F5624] font-semibold">
                    7 Aydın Antik Kenti · Açık Hava Müzeleri
                  </div>
                  <div className="font-display text-base font-bold text-[#2E2219]">
                    Tralleis, Magnesia, Nysa, Afrodisias, Priene, Milet &amp; Alinda
                  </div>
                  <p className="text-xs text-[#5E4732] leading-relaxed max-w-2xl">
                    Aydın’ın yedi büyük antik kentini taş kemerleri, sütunlu agoraları, tonozlu
                    mahzenleri ve Sesli Rehber destekli {MUSEUM_EXHIBITS.length} müze eseriyle
                    yerinde inceleyin.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('museum')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#8F5624] hover:bg-[#7A471D] text-[#FBF6EC] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                >
                  <Landmark className="w-4 h-4" aria-hidden="true" />
                  <span>Antik Kentlere Bak</span>
                </button>
              </div>
            </div>
          ) : tab === 'museum' ? (
            <div className="space-y-5">
              {/* 7-City Selector Strip */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedCityFilter('all')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    selectedCityFilter === 'all'
                      ? 'bg-[#8F5624] text-[#FBF6EC]'
                      : 'bg-[#FBF6EC] text-[#57422E] border border-[#D4C1A2] hover:bg-[#EFE4D0]'
                  }`}
                >
                  Tümü{' '}
                  <span className="font-mono-num opacity-80">
                    {discoveredMuseumIds.length}/{MUSEUM_EXHIBITS.length}
                  </span>
                </button>
                {ANCIENT_CITIES.map((c) => {
                  const list = getExhibitsForCity(c.id);
                  const found = list.filter((e) => discoveredMuseumIds.includes(e.id)).length;
                  const active = selectedCityFilter === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedCityFilter(c.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#8F5624] text-[#FBF6EC]'
                          : 'bg-[#FBF6EC] text-[#57422E] border border-[#D4C1A2] hover:bg-[#EFE4D0]'
                      }`}
                    >
                      {c.shortName}{' '}
                      <span className="font-mono-num opacity-80">
                        {found}/{list.length}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Active City Hero Banner OR 7-City Visual Gallery Grid */}
              {selectedCityDef ? (
                <div className="rounded-xl overflow-hidden bg-[#EFE4D0] border border-[#C6AC84] grid grid-cols-1 sm:grid-cols-[220px_1fr]">
                  <div className="aspect-[16/10] sm:aspect-auto border-b sm:border-b-0 sm:border-r border-[#CBB694]">
                    <AncientCityPreviewArt cityId={selectedCityDef.id} />
                  </div>
                  <div className="p-4 sm:p-5 flex flex-col justify-between gap-3">
                    <div>
                      <div className="text-[11px] uppercase tracking-[0.06em] font-semibold text-[#8F5624]">
                        {selectedCityDef.district} · {selectedCityDef.era} ·{' '}
                        <span className="font-mono-num">
                          {filteredExhibits.filter((e) => discoveredMuseumIds.includes(e.id)).length}{' '}
                          / {filteredExhibits.length} Eser
                        </span>
                      </div>
                      <div className="font-display text-lg font-bold text-[#2E2219] mt-1">
                        {selectedCityDef.name}
                      </div>
                      <p className="text-xs text-[#584330] mt-1 leading-relaxed">
                        {selectedCityDef.description}
                      </p>
                    </div>
                    {onEnterAncientMuseum && (
                      <div>
                        <button
                          type="button"
                          onClick={() => onEnterAncientMuseum(selectedCityDef.id)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#8F5624] hover:bg-[#7A471D] text-[#FBF6EC] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                        >
                          <Landmark className="w-4 h-4" aria-hidden="true" />
                          <span>{selectedCityDef.shortName}’a Gir</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-xl p-4 sm:p-5 bg-[#EFE4D0] border border-[#C6AC84]">
                    <div className="text-[11px] uppercase tracking-[0.08em] font-semibold text-[#8F5624]">
                      Aydın Antik Kentleri Açık Hava Müze Ağı ·{' '}
                      <span className="font-mono-num">
                        {discoveredMuseumIds.length} / {MUSEUM_EXHIBITS.length} Eser
                      </span>
                    </div>
                    <div className="font-display text-base font-bold text-[#2E2219] mt-1">
                      7 Girilebilir 1:1 Antik Kent — Kemerler, Tiyatrolar, Tapınaklar ve Mahzenler
                    </div>
                    <p className="text-xs text-[#5E4732] mt-1 leading-relaxed">
                      Dilediğiniz antik kente doğrudan girerek bilgi noktalarına yaklaşın, [E] ile
                      eserleri inceleyin ve Türkçe Sesli Rehber’i dinleyin.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    {ANCIENT_CITIES.map((c) => {
                      const list = getExhibitsForCity(c.id);
                      const found = list.filter((e) => discoveredMuseumIds.includes(e.id)).length;
                      return (
                        <div
                          key={c.id}
                          className="rounded-xl bg-[#FBF6EC] border border-[#D4C1A2] overflow-hidden flex flex-col justify-between shadow-xs"
                        >
                          <div>
                            <div className="aspect-[16/9] border-b border-[#DFD0B5]">
                              <AncientCityPreviewArt cityId={c.id} />
                            </div>
                            <div className="p-3.5 space-y-1">
                              <div className="flex items-center justify-between gap-2 text-[10px] uppercase tracking-[0.05em] font-semibold text-[#8F5624]">
                                <span className="truncate">{c.district}</span>
                                <span className="font-mono-num shrink-0">
                                  {found}/{list.length}
                                </span>
                              </div>
                              <div className="font-display text-sm font-bold text-[#2E2219]">
                                {c.shortName}
                              </div>
                              <p className="text-[11px] text-[#5E4732] line-clamp-2 leading-relaxed">
                                {c.tagline}
                              </p>
                            </div>
                          </div>
                          {onEnterAncientMuseum && (
                            <div className="px-3.5 pb-3.5">
                              <button
                                type="button"
                                onClick={() => onEnterAncientMuseum(c.id)}
                                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#8F5624] hover:bg-[#7A471D] text-[#FBF6EC] text-xs font-semibold transition-colors cursor-pointer"
                              >
                                <Landmark className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Kente Gir</span>
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Curated Exhibit Collection Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredExhibits.map((ex) => {
                  const isFound = discoveredMuseumIds.includes(ex.id);
                  const cityLabel = ANCIENT_CITY_MAP.get(ex.cityId)?.shortName;
                  return (
                    <div
                      key={ex.id}
                      className="flex flex-col justify-between rounded-xl p-4 sm:p-5 bg-[#FBF6EC] border border-[#D4C1A2] shadow-xs"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[#7D644B] mb-1.5 font-medium">
                          <span className="font-mono-num truncate">
                            {selectedCityFilter === 'all' && cityLabel ? `${cityLabel} · ` : ''}
                            {ex.catalogCode} · {ex.zone}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 font-semibold shrink-0 ${
                              isFound ? 'text-[#466B3F]' : 'text-[#B84C2E]'
                            }`}
                          >
                            {isFound ? (
                              <>
                                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>İncelendi</span>
                              </>
                            ) : (
                              <>
                                <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Keşfedilmedi</span>
                              </>
                            )}
                          </span>
                        </div>

                        <h3 className="font-display text-base font-bold text-[#2E2219]">
                          {ex.title}
                        </h3>
                        <p className="text-[11px] text-[#8F5624] font-semibold mt-0.5 mb-2">
                          {ex.period}
                        </p>
                        <p className="text-xs text-[#4C3929] leading-relaxed">
                          {isFound ? ex.historicalStory : ex.shortDescription}
                        </p>
                      </div>

                      <div className="flex items-center justify-between pt-3 mt-3 border-t border-[#E2D4BC] text-xs">
                        <span className="text-[#72573E] truncate max-w-[68%]">{ex.material}</span>
                        <span className="text-[#B54B34] font-semibold font-mono-num shrink-0">
                          +{ex.rewardCoins} İncir
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : tab === 'errands' ? (
            <div className="space-y-3.5">
              {COZY_ERRANDS.length === 0 && (
                <div className="rounded-xl border border-[#D4C1A2] bg-[#FBF6EC] px-6 py-10 text-center space-y-2">
                  <p className="font-display text-base font-bold text-[#2E2219]">
                    Sakin Görevler Yenileniyor
                  </p>
                  <p className="text-xs text-[#6A523B] max-w-md mx-auto leading-relaxed">
                    Özel binalar ve esnaf noktaları haritaya eklendikçe yeni teslimat ve şehir
                    görevleri burada açılacak.
                  </p>
                </div>
              )}
              {COZY_ERRANDS.map((err) => {
                const isActive = activeErrand?.id === err.id;
                const isCompleted = completedErrandIds.includes(err.id);
                const fromName =
                  LANDMARKS.find((l) => l.id === err.fromLandmarkId)?.name || '';
                const toName =
                  LANDMARKS.find((l) => l.id === err.toLandmarkId)?.name || '';
                return (
                  <div
                    key={err.id}
                    className="flex flex-col md:flex-row md:items-center justify-between gap-4 rounded-xl p-4 sm:p-5 bg-[#FBF6EC] border border-[#D4C1A2] shadow-xs"
                  >
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#B54B34] font-semibold">
                        <Package className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {fromName} → {toName}
                        </span>
                        {isCompleted && (
                          <span className="inline-flex items-center gap-1 text-[#466B3F] font-semibold">
                            <span>·</span>
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Tamamlandı</span>
                          </span>
                        )}
                      </div>
                      <h3 className="font-display text-base font-bold text-[#2E2219]">
                        {err.title}
                      </h3>
                      <p className="text-xs text-[#4C3929] max-w-xl leading-relaxed">
                        {err.description}
                      </p>
                      {isActive && (
                        <p className="text-xs text-[#466B3F] font-semibold pt-0.5">
                          <span>Durum: </span>
                          <span key={errandPickedUp ? 'deliver' : 'pickup'}>
                            {errandPickedUp
                              ? `Teslimat için ${toName} noktasına gidin`
                              : `Paketi almak için ${fromName} noktasına gidin`}
                          </span>
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-xs text-[#B54B34] font-semibold font-mono-num">
                        +{err.rewardCoins} Puan
                      </span>
                      <button
                        type="button"
                        onClick={() => onSelectErrand(isActive ? null : err)}
                        className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          isActive
                            ? 'bg-[#EFE2CB] text-[#2E2219] border border-[#CBB694] hover:bg-[#E4D3B5]'
                            : 'bg-[#C45842] text-[#FBF6EC] hover:bg-[#AF4B36]'
                        }`}
                      >
                        <span key={isActive ? 'drop' : 'take'}>
                          {isActive ? 'Görevi Bırak' : 'Görevi Al'}
                        </span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl p-4 sm:p-5 bg-[#EFE4D0] border border-[#C6AC84]">
                <div className="text-[11px] uppercase tracking-[0.08em] font-semibold text-[#466B3F]">
                  Yaşayan Efeler · Günlük Genişleme Kayıtları
                </div>
                <p className="text-xs text-[#4C3929] mt-1 leading-relaxed">
                  Efeler: Aydın Yolları sürekli gelişerek yeni mahalleler, mimari yapılar, hareketli
                  yaşam detayları ve sakin etkileşimler ekler.
                </p>
              </div>

              <div className="space-y-3.5">
                {DAILY_EVOLUTION_LOG.map((entry) => {
                  const targetLm = entry.landmarkId
                    ? LANDMARKS.find((l) => l.id === entry.landmarkId)
                    : undefined;
                  return (
                    <div
                      key={entry.id}
                      className="rounded-xl p-4 sm:p-5 bg-[#FBF6EC] border border-[#D4C1A2] shadow-xs space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#72573E] font-medium">
                        <span className="font-mono-num">
                          Gün {entry.dayNumber} · {entry.date} · {entry.category}
                        </span>
                        {targetLm && (
                          <button
                            type="button"
                            onClick={() => onNavigateToLandmark(targetLm)}
                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#EFE2CB] hover:bg-[#C45842] text-[#2E2219] hover:text-[#FBF6EC] border border-[#CBB694] hover:border-[#C45842] text-xs font-semibold transition-colors cursor-pointer"
                          >
                            <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Yakınına Git</span>
                          </button>
                        )}
                      </div>

                      <h3 className="font-display text-base font-bold text-[#2E2219]">
                        {entry.title}
                      </h3>

                      <p className="text-xs text-[#4C3929] leading-relaxed">{entry.summary}</p>

                      <ul className="space-y-1 pt-2 border-t border-[#E2D4BC]">
                        {entry.highlights.map((h, i) => (
                          <li
                            key={i}
                            className="flex items-start gap-2 text-xs text-[#5E4732] leading-relaxed"
                          >
                            <span className="text-[#466B3F] font-bold">·</span>
                            <span>{h}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>

              <div className="rounded-xl p-4 sm:p-5 bg-[#FBF6EC] border border-[#D4C1A2] space-y-2">
                <div className="text-[11px] uppercase tracking-[0.08em] font-semibold text-[#B54B34]">
                  Sıradaki Gelişim Fikirleri (Yol Haritası)
                </div>
                <ul className="space-y-1">
                  {UPCOMING_EVOLUTION_IDEAS.map((idea, idx) => (
                    <li key={idx} className="flex items-start gap-2 text-xs text-[#5E4732]">
                      <span className="text-[#B54B34] font-bold">·</span>
                      <span>{idea}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
