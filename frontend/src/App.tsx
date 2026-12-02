import React, { useEffect, useMemo, useRef, useState } from 'react';
import { buildVisemeTimeline, ipaToViseme } from '../../app/static/visemes.mjs';
import { phonemeTimings, wordSymbols } from './lipsync';
import { COACH_TOUR_BEATS, PracticeJourney, type JourneyStep } from './practice-journey';
import {
  Award,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Flame,
  Globe,
  Mic,
  Moon,
  Play,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Square,
  Sun,
  Target,
  Trash2,
  TrendingUp,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {
  ChunkyButton,
  GameCard,
  IconTile,
  Pill,
  ProgressRing,
  Raised,
  StarRow,
  StatTile,
  getGameTone,
  useCardColors,
  useTheme,
} from './game-ui';
import {
  computeClientArticulatoryDiff,
  computeClientConnectedSpeech,
  computeClientWordStress,
  downsampleBuffer,
  encodeMono16kWav,
  launchConfetti,
  mergeBuffers,
  playTone,
  playVictoryChime,
  trimSilenceClientSide,
} from './audio-utils';
import {
  CATEGORY_OPTIONS,
  FALLBACK_SEED_ITEMS,
  FRIENDLY_PHONEME_GUIDES,
  LANGUAGE_OPTIONS,
  type LibraryItem,
  type LibraryItemCreateInput,
  type LibraryStats,
} from './library-data';

declare global {
  interface Window {
    AvatarCoachEngine?: {
      PixiRenderer: new () => any;
      AvatarRuntime: new (opts: { characterUrl: string; renderer: any }) => any;
    };
  }
}

interface PhonemeItem {
  expected: string | null;
  heard: string | null;
  gop_score: number;
  error: 'substitution' | 'deletion' | 'insertion' | null;
  articulatory_diff?: string | null;
  /** per-phoneme times in the recording, when the backend sends them */
  start_ms?: number | null;
  end_ms?: number | null;
}

interface SyllableStressItem {
  syllable_ipa: string;
  stress: 'primary' | 'secondary' | 'unstressed';
  duration_ms?: number;
  score?: number;
}

interface WordStressDiagnostic {
  syllable_count: number;
  expected_primary_index: number;
  detected_peak_index: number;
  stress_correct: boolean;
  stress_pattern_display: string;
  coaching_tip?: string | null;
  tip?: string | null;
  syllables: SyllableStressItem[];
}

interface WordItem {
  word: string;
  score?: number;
  status?: 'correct' | 'warning' | 'mispronounced' | 'omitted';
  expected_ipa: string;
  heard_ipa?: string;
  start_ms?: number;
  end_ms?: number;
  phonemes: (PhonemeItem | string)[];
  syllables?: SyllableStressItem[];
  word_stress?: WordStressDiagnostic | null;
}

interface WordLinkDiagnostic {
  from_word: string;
  to_word: string;
  link_type: 'consonant_to_vowel' | 'consonant_cluster' | 'vowel_to_vowel' | 'normal';
  gap_ms: number;
  status?: 'smooth_link' | 'natural_pause' | 'choppy_pause';
  linked_smoothly?: boolean;
  coaching_tip?: string | null;
  tip?: string | null;
}

interface ConnectedSpeechReport {
  linking_score: number;
  smooth_links_count?: number;
  choppy_Pause_count?: number;
  intonation_contour_hz?: number[];
  intonation_type: string;
  summary_tip: string;
  links: WordLinkDiagnostic[];
}

interface AssessResponse {
  overall_score: number;
  metrics: {
    accuracy: number;
    fluency: number;
    prosody_similarity: number;
  };
  words: WordItem[];
  connected_speech?: ConnectedSpeechReport | null;
}

type MainTab = 'practice' | 'livestt' | 'library' | 'progress';
type ApiTarget = 'aws' | 'local';

const CHARACTERS = [
  { id: 'speech-bubble-sprite', label: 'Speech-Bubble Sprite', emoji: '💬', tagline: 'Full lip-sync · Cheerful speech buddy' },
  { id: 'geometric-fox', label: 'Geometric Fox', emoji: '🦊', tagline: 'Full lip-sync · Playful & sharp' },
  { id: 'bauhaus-songbird', label: 'Bauhaus Songbird', emoji: '🐦', tagline: 'Full lip-sync · Musical songbird' },
  { id: 'yellow-duck', label: 'Yellow Duck', emoji: '🦆', tagline: 'Expressive · Friendly duck' },
  { id: 'simple-cat', label: 'Simple Cat', emoji: '🐱', tagline: 'Minimalist · Calm studio cat' },
];

const INTONATION_LABELS: Record<string, string> = {
  falling_statement: 'falls at the end',
  rising_question: 'rises at the end',
  flat_monotone: 'stays flat',
  expressive: 'expressive',
};

function friendlyVisemeLabel(viseme: string): string {
  switch (viseme) {
    case 'mbp':
      return 'Closed Lips (M, B, P)';
    case 'fv':
      return 'Top Teeth on Bottom Lip (F, V)';
    case 'th':
      return 'Tongue Between Teeth (TH)';
    case 'sh':
      return 'Rounded Forward Lips (SH, CH, R)';
    case 'o':
      return 'Rounded Lips (O, OO, W)';
    case 'wide':
      return 'Wide Smile (EE, S, Z)';
    case 'eh':
      return 'Mid Relaxed Jaw (EH, UH)';
    case 'open':
      return 'Open Jaw (AH, AA)';
    case 'smile':
      return 'Relaxed Smile';
    default:
      return 'Neutral Mouth';
  }
}

const LOCAL_LIBRARY_KEY = 'gts_pronunciation_library_v2';
const LOCAL_ATTEMPTS_KEY = 'gts_pronunciation_attempts_v2';

function mergeSeedWithItems(existing: LibraryItem[]): LibraryItem[] {
  const seen = new Set(existing.map((i) => `${i.language}:${i.text.trim().toLowerCase()}`));
  let maxId = existing.reduce((m, i) => Math.max(m, i.id), 0);
  const merged = [...existing];
  for (const seed of FALLBACK_SEED_ITEMS) {
    const key = `${seed.language}:${seed.text.trim().toLowerCase()}`;
    if (!seen.has(key)) {
      maxId += 1;
      merged.push({ ...seed, id: maxId });
      seen.add(key);
    }
  }
  return merged;
}

function loadFallbackLibrary(): LibraryItem[] {
  try {
    const raw = localStorage.getItem(LOCAL_LIBRARY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const merged = mergeSeedWithItems(parsed);
        localStorage.setItem(LOCAL_LIBRARY_KEY, JSON.stringify(merged));
        return merged;
      }
    }
  } catch {}
  localStorage.setItem(LOCAL_LIBRARY_KEY, JSON.stringify(FALLBACK_SEED_ITEMS));
  return FALLBACK_SEED_ITEMS;
}

function saveFallbackLibrary(items: LibraryItem[]) {
  try {
    localStorage.setItem(LOCAL_LIBRARY_KEY, JSON.stringify(items));
  } catch {}
}

export default function App() {
  const { isDark, toggleTheme } = useTheme();
  const c = useCardColors();

  // --- Navigation & Settings ---
  const [activeTab, setActiveTab] = useState<MainTab>('practice');
  const [apiTarget, setApiTarget] = useState<ApiTarget>('aws');
  const [serverOnline, setServerOnline] = useState<boolean>(false);
  const [showSettingsModal, setShowSettingsModal] = useState<boolean>(false);
  const [showFilterModal, setShowFilterModal] = useState<boolean>(false);
  const [showMoreModal, setShowMoreModal] = useState<boolean>(false);
  const [showEngineChoice, setShowEngineChoice] = useState<boolean>(false);
  const [autoStopVad, setAutoStopVad] = useState<boolean>(true);
  const [soundEffectsOn, setSoundEffectsOn] = useState<boolean>(true);

  const isLocalViteDev =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
    window.location.port === '5173';

  const apiBase =
    apiTarget === 'aws'
      ? isLocalViteDev
        ? '/aws-api'
        : typeof window !== 'undefined' && window.location.hostname.includes('18-234-54-50')
        ? ''
        : 'https://18-234-54-50.nip.io'
      : isLocalViteDev
      ? '/local-api'
      : 'http://127.0.0.1:8000';

  // --- Library Database State ---
  const [libraryItems, setLibraryItems] = useState<LibraryItem[]>(() => loadFallbackLibrary());
  const [libraryStats, setLibraryStats] = useState<LibraryStats | null>(null);
  const [usingServerDb, setUsingServerDb] = useState<boolean>(false);

  // --- Practice Filters & Active Item (Default: German 'de') ---
  const [selectedLang, setSelectedLang] = useState<string>('de');
  const [filterType, setFilterType] = useState<'all' | 'word' | 'phrase'>('all');
  const [filterDifficulty, setFilterDifficulty] = useState<string>('all');
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [activeItemId, setActiveItemId] = useState<number>(47); // Default German: "Guten Morgen, wie geht es Ihnen"
  const [referenceText, setReferenceText] = useState<string>('Guten Morgen, wie geht es Ihnen');
  const [speechSpeed, setSpeechSpeed] = useState<number>(1.0);

  // --- Add / Edit Word or Phrase Modal State ---
  const [showItemModal, setShowItemModal] = useState<boolean>(false);
  const [editingItem, setEditingItem] = useState<LibraryItem | null>(null);
  const [formText, setFormText] = useState<string>('');
  const [formType, setFormType] = useState<'word' | 'phrase'>('phrase');
  const [formLang, setFormLang] = useState<string>('de');
  const [formDifficulty, setFormDifficulty] = useState<'Beginner' | 'Intermediate' | 'Advanced'>('Beginner');
  const [formCategory, setFormCategory] = useState<string>('Daily Essentials');
  const [formFocusPhoneme, setFormFocusPhoneme] = useState<string>('');
  const [formTip, setFormTip] = useState<string>('');
  const [savingItem, setSavingItem] = useState<boolean>(false);

  // --- Pronunciation Practice & Assessment State ---
  const [previewWords, setPreviewWords] = useState<WordItem[]>([]);
  const [assessResult, setAssessResult] = useState<AssessResponse | null>(null);
  const [selectedWordIdx, setSelectedWordIdx] = useState<number>(0);
  const [speakingWordIdx, setSpeakingWordIdx] = useState<number | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showResultPopup, setShowResultPopup] = useState<boolean>(false);
  const [countdownValue, setCountdownValue] = useState<number | null>(null);

  // --- Audio Recording & Playback State ---
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [isPlayingMyVoice, setIsPlayingMyVoice] = useState<boolean>(false);
  const [liveMicLevel, setLiveMicLevel] = useState<number>(0);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | null>(null);
  const recordedSamplesRef = useRef<Float32Array | null>(null);
  const myVoiceAudioRef = useRef<HTMLAudioElement | null>(null);
  const myVoiceTimerRef = useRef<number | null>(null);

  // --- Mode A: Two-Pass Hybrid Live STT (Pass 1 Instant Stream + Pass 2 faster-whisper-small) ---
  const [sttEngineMode, setSttEngineMode] = useState<'hybrid' | 'whisper_only' | 'browser_only'>('hybrid');
  const [lastSttSource, setLastSttSource] = useState<string>('');
  const [lastWhisperText, setLastWhisperText] = useState<string>('');
  const [lastBrowserText, setLastBrowserText] = useState<string>('');
  const [isLiveSttStreaming, setIsLiveSttStreaming] = useState<boolean>(false);
  const [isSttRecordingClip, setIsSttRecordingClip] = useState<boolean>(false);
  const [vadVoiceActive, setVadVoiceActive] = useState<boolean>(false);
  const [isPass2Verifying, setIsPass2Verifying] = useState<boolean>(false);
  const [liveSttInterim, setLiveSttInterim] = useState<string>('');
  const [liveSttFinalList, setLiveSttFinalList] = useState<string[]>([]);
  const [liveSttConfidence, setLiveSttConfidence] = useState<number | null>(null);
  const [modeAReady, setModeAReady] = useState<boolean>(false);
  const [modeAProvider, setModeAProvider] = useState<string>('Nemotron 3.5 Streaming 0.6B');
  const browserSttRef = useRef<any>(null);
  const liveWsRef = useRef<WebSocket | null>(null);
  const wsFinalSegmentsRef = useRef<string[]>([]);
  const pass1CommittedRef = useRef<string[]>([]);
  const pass1InterimRef = useRef<string>('');
  const liveSttChunksRef = useRef<Float32Array[]>([]);
  const isLiveSttRef = useRef<boolean>(false);
  const isSttClipRef = useRef<boolean>(false);

  // --- Learner Gamification State ---
  const [xp, setXp] = useState<number>(() => Number(localStorage.getItem('gts_xp') || '0'));
  const [streak, setStreak] = useState<number>(() => Number(localStorage.getItem('gts_streak') || '0'));

  // --- 3D Avatar Coach & Guided Journey State ---
  const [characterId, setCharacterId] = useState<string>('speech-bubble-sprite');
  const [mouthViseme, setMouthViseme] = useState<string>('neutral');
  const [journeyStep, setJourneyStep] = useState<JourneyStep>('coach');
  const [hideWords, setHideWords] = useState<boolean>(false);
  const [showSoundDetails, setShowSoundDetails] = useState<boolean>(false);
  const [hasListened, setHasListened] = useState<boolean>(false);
  const [tourIndex, setTourIndex] = useState<number | null>(() =>
    localStorage.getItem('gts_tour_done') ? null : 0
  );
  const [isMobileView, setIsMobileView] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 880px)').matches : false
  );
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 880px)');
    const onChange = (e: MediaQueryListEvent) => setIsMobileView(e.matches);
    setIsMobileView(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const [coachBubble, setCoachBubble] = useState<string>(
    '👋 Pick your favorite coach, then I’ll guide you step by step!'
  );
  const avatarHostRef = useRef<HTMLDivElement | null>(null);
  const avatarRuntimeRef = useRef<any>(null);
  const avatarRendererRef = useRef<any>(null);
  const loadedCharacterRef = useRef<string | null>(null);
  const visemeTimersRef = useRef<number[]>([]);

  // --- Recording Refs ---
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const chunksRef = useRef<Float32Array[]>([]);
  const speechDetectedRef = useRef<boolean>(false);
  const silentFramesRef = useRef<number>(0);
  const isRecordingRef = useRef<boolean>(false);

  // Filtered items for Practice Strip & Library View
  const filteredItems = useMemo(() => {
    return libraryItems.filter((item) => {
      if (selectedLang !== 'all' && selectedLang !== 'auto' && item.language !== selectedLang) return false;
      if (filterType !== 'all' && item.item_type !== filterType) return false;
      if (
        filterDifficulty !== 'all' &&
        item.difficulty.toLowerCase() !== filterDifficulty.toLowerCase()
      ) {
        return false;
      }
      if (filterCategory !== 'all' && item.category.toLowerCase() !== filterCategory.toLowerCase()) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const match =
          item.text.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q) ||
          item.focus_phoneme.toLowerCase().includes(q) ||
          item.meaning_or_tip.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [libraryItems, selectedLang, filterType, filterDifficulty, filterCategory, searchQuery]);

  const activeLibraryItem = useMemo(
    () => libraryItems.find((i) => i.id === activeItemId) || null,
    [libraryItems, activeItemId]
  );

  // --- Sound Effects Helper ---
  const triggerTone = (freq: number, dur: number) => {
    if (soundEffectsOn) playTone(freq, dur);
  };

  // --- Load Health, Library Items, and Stats ---
  const fetchHealthAndLibrary = async () => {
    try {
      const hRes = await fetch(`${apiBase}/health`);
      if (hRes.ok) {
        const hData = await hRes.json();
        setServerOnline(Boolean(hData?.mode_b?.ready));
        setModeAReady(Boolean(hData?.mode_a?.ready));
        if (typeof hData?.mode_a?.provider === 'string' && hData.mode_a.provider) {
          setModeAProvider(
            hData.mode_a.provider.includes('nemotron')
              ? 'Nemotron 3.5 Streaming 0.6B'
              : hData.mode_a.provider
          );
        }
      } else {
        setServerOnline(false);
        setModeAReady(false);
      }
    } catch {
      setServerOnline(false);
    }

    // Try loading items from SQLite backend
    try {
      const iRes = await fetch(`${apiBase}/api/v1/library/items`);
      if (iRes.ok) {
        const items: LibraryItem[] = await iRes.json();
        if (Array.isArray(items) && items.length > 0) {
          const merged = mergeSeedWithItems(items);
          setLibraryItems(merged);
          saveFallbackLibrary(merged);
          setUsingServerDb(true);
        }
      } else {
        setUsingServerDb(false);
      }
    } catch {
      setUsingServerDb(false);
    }

    try {
      const sRes = await fetch(`${apiBase}/api/v1/library/stats`);
      if (sRes.ok) {
        const st: LibraryStats = await sRes.json();
        setLibraryStats(st);
      }
    } catch {}
  };

  useEffect(() => {
    fetchHealthAndLibrary();
  }, [apiBase]);

  // --- Fetch Phonemize Preview when Reference Text or Language Changes ---
  useEffect(() => {
    const timer = window.setTimeout(async () => {
      const text = referenceText.trim();
      if (!text) {
        setPreviewWords([]);
        return;
      }
      try {
        const res = await fetch(
          `${apiBase}/api/v1/pronunciation/phonemize?text=${encodeURIComponent(text)}&language=${encodeURIComponent(selectedLang)}`
        );
        if (res.ok) {
          const data = await res.json();
          setPreviewWords(data.words || []);
          return;
        }
      } catch {}
      setPreviewWords(
        text.split(/\s+/).map((w) => ({
          word: w,
          expected_ipa: '...',
          phonemes: [],
        }))
      );
    }, 180);
    return () => window.clearTimeout(timer);
  }, [referenceText, selectedLang, apiBase]);

  // --- Initialize & Reuse 3D Avatar Coach ---
  useEffect(() => {
    return () => {
      avatarRuntimeRef.current?.destroy();
      avatarRuntimeRef.current = null;
      avatarRendererRef.current = null;
      loadedCharacterRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (activeTab !== 'practice') return;
    let cancelled = false;
    async function bootAvatar() {
      if (!window.AvatarCoachEngine || !avatarHostRef.current) return;
      try {
        let rt = avatarRuntimeRef.current;
        if (!rt) {
          const renderer = new window.AvatarCoachEngine.PixiRenderer();
          const created = new window.AvatarCoachEngine.AvatarRuntime({
            characterUrl: `/characters/${characterId}`,
            renderer,
          });
          await created.ready;
          if (cancelled || !avatarHostRef.current) {
            created.destroy();
            return;
          }
          if (avatarRuntimeRef.current) {
            created.destroy();
            rt = avatarRuntimeRef.current;
          } else {
            avatarHostRef.current.innerHTML = '';
            const canvas = renderer.getSurfaceElement();
            if (canvas) {
              canvas.style.width = '100%';
              canvas.style.height = '100%';
              canvas.style.objectFit = 'contain';
              avatarHostRef.current.appendChild(canvas);
            }
            created.on('mouth.changed', ({ mouth }: { mouth: string }) => {
              setMouthViseme(mouth);
            });
            avatarRuntimeRef.current = created;
            avatarRendererRef.current = renderer;
            rt = created;
          }
        } else {
          // Re-attach canvas if user switched away from Practice tab and came back
          const canvas = avatarRendererRef.current?.getSurfaceElement?.();
          if (canvas && avatarHostRef.current && canvas.parentElement !== avatarHostRef.current) {
            avatarHostRef.current.innerHTML = '';
            avatarHostRef.current.appendChild(canvas);
          }
        }
        if (loadedCharacterRef.current !== characterId) {
          await rt.load(`/characters/${characterId}`);
          loadedCharacterRef.current = characterId;
        }
        if (typeof rt.setGaze === 'function') {
          if (isMobileView && journeyStep !== 'coach') rt.setGaze('down', 0.65);
          else if (!isMobileView && journeyStep === 'listen') rt.setGaze('right', 0.8);
          else rt.setGaze('forward');
        }
      } catch (e) {
        console.warn('Avatar Coach init notice:', e);
      }
    }
    bootAvatar();
    return () => {
      cancelled = true;
    };
  }, [characterId, activeTab]);

  // --- Coach Guided Tour & Contextual Step Guidance ---
  const finishTour = () => {
    localStorage.setItem('gts_tour_done', '1');
    setTourIndex(null);
    setJourneyStep('coach');
    const coachName = CHARACTERS.find((ch) => ch.id === characterId)?.label || 'your coach';
    setCoachBubble(`👋 Hi! I'm <strong>${coachName}</strong>. Pick your favorite coach, then tap <strong>Continue</strong>!`);
  };

  const handleAdvanceTour = () => {
    if (tourIndex === null) return;
    if (tourIndex >= COACH_TOUR_BEATS.length - 1) {
      finishTour();
      return;
    }
    const next = tourIndex + 1;
    setTourIndex(next);
    setJourneyStep(COACH_TOUR_BEATS[next].step);
  };

  const handleStartTour = () => {
    setTourIndex(0);
    setJourneyStep(COACH_TOUR_BEATS[0].step);
    if (avatarRuntimeRef.current) {
      avatarRuntimeRef.current.setExpression('happy', 0.85);
      avatarRuntimeRef.current.playGesture('nod');
    }
  };

  useEffect(() => {
    if (activeTab !== 'practice' || isRecording || isAnalyzing) return;
    const rt = avatarRuntimeRef.current;
    const cardGazeDir = isMobileView ? 'down' : 'right';
    const cardGazeAmount = isMobileView ? 0.65 : 0.8;
    const restGazeDir = isMobileView ? 'down' : 'forward';
    const restGazeAmount = isMobileView ? 0.55 : 1;
    if (tourIndex !== null) {
      const beat = COACH_TOUR_BEATS[tourIndex];
      if (beat) setJourneyStep(beat.step);
      if (rt) {
        rt.setActivity(beat?.step === 'speak' ? 'listening' : 'idle');
        rt.setExpression('happy', 0.65);
        if (typeof rt.setGaze === 'function') {
          if (beat?.step === 'coach') rt.setGaze('forward');
          else if (beat?.step === 'listen') rt.setGaze(cardGazeDir, cardGazeAmount);
          else rt.setGaze(restGazeDir, restGazeAmount);
        }
      }
      return;
    }
    if (journeyStep === 'coach') {
      const coachName = CHARACTERS.find((ch) => ch.id === characterId)?.label || 'your coach';
      if (rt) {
        rt.setActivity('idle');
        rt.setExpression('happy', 0.65);
        if (typeof rt.setGaze === 'function') rt.setGaze('forward');
      }
      setCoachBubble(`👋 Hi! I'm <strong>${coachName}</strong>. Pick your coach, then tap <strong>Continue</strong>!`);
    } else if (journeyStep === 'choose') {
      if (rt) {
        rt.setActivity('idle');
        rt.setExpression('happy', 0.45);
        if (typeof rt.setGaze === 'function') rt.setGaze(restGazeDir, restGazeAmount);
      }
      setCoachBubble('👋 Pick a word or phrase — or type your own at the bottom!');
    } else if (journeyStep === 'listen') {
      if (rt) {
        rt.setActivity('idle');
        rt.setExpression('neutral', 1);
        if (typeof rt.setGaze === 'function') rt.setGaze(cardGazeDir, cardGazeAmount);
      }
      if (!hasListened) {
        setCoachBubble('👂 Tap <strong>Listen</strong> and watch my mouth shape, or toggle <strong>Hide words</strong> to train by ear.');
      }
    } else if (journeyStep === 'speak') {
      if (rt) {
        rt.setActivity('listening');
        rt.setExpression('neutral', 1);
        if (typeof rt.setGaze === 'function') rt.setGaze(restGazeDir, restGazeAmount);
      }
      setCoachBubble('🎙️ Your turn! Tap <strong>Tap to Speak</strong> and say it clearly.');
    } else if (journeyStep === 'review') {
      if (rt && typeof rt.setGaze === 'function') {
        rt.setGaze(restGazeDir, restGazeAmount);
      }
    }
  }, [journeyStep, tourIndex, activeTab, isRecording, isAnalyzing, hasListened, characterId, isMobileView]);

  const clearVisemeTimers = () => {
    visemeTimersRef.current.forEach((id) => window.clearTimeout(id));
    visemeTimersRef.current = [];
  };

  const setAvatarViseme = (viseme: string) => {
    setMouthViseme(viseme);
    if (avatarRuntimeRef.current) {
      avatarRuntimeRef.current.setMouth(viseme);
    }
  };

  const wordPhonemes = (w: WordItem): string[] => wordSymbols(w);

  /** Stops any lip-sync (the runtime's or the timer fallback) and returns the mouth to rest. */
  const stopLipSync = () => {
    clearVisemeTimers();
    avatarRuntimeRef.current?.stopIPA?.();
  };

  // Free-running playback (browser TTS has no timestamps): spread the word's shapes over durationMs.
  const animateWordVisemes = (wordObj: WordItem | undefined, durationMs = 380) => {
    if (!wordObj) return;
    clearVisemeTimers();
    const list = wordPhonemes(wordObj);
    const runtime = avatarRuntimeRef.current;
    if (runtime?.speakIPA && list.length > 0) {
      // the runtime paces the shapes, holds each long enough to see and returns the mouth to rest
      void runtime.speakIPA(list.join(''), { durationMs: Math.max(120, durationMs) });
      return;
    }
    if (list.length === 0) {
      setAvatarViseme(ipaToViseme(wordObj.expected_ipa));
      return;
    }
    const timeline = buildVisemeTimeline(list, 0, Math.max(120, durationMs));
    timeline.forEach((seg) => {
      visemeTimersRef.current.push(window.setTimeout(() => setAvatarViseme(seg.viseme), seg.startMs));
    });
    visemeTimersRef.current.push(
      window.setTimeout(() => setAvatarViseme('neutral'), timeline[timeline.length - 1].endMs + 60)
    );
  };

  // --- Select a Word or Phrase from the Library ---
  const selectLibraryItemForPractice = (item: LibraryItem) => {
    setActiveItemId(item.id);
    setSelectedLang(item.language);
    setReferenceText(item.text);
    setAssessResult(null);
    setSelectedWordIdx(0);
    setHasListened(false);
    setShowSoundDetails(false);
    setShowResultPopup(false);
    setErrorMsg(null);
    setActiveTab('practice');
    setJourneyStep('listen');
    setCoachBubble(
      item.meaning_or_tip
        ? `💡 <strong>Coach Tip:</strong> ${item.meaning_or_tip}`
        : `👂 Tap <strong>Listen</strong> to hear "<strong>${item.text}</strong>" and watch my mouth shape!`
    );
    triggerTone(520, 0.05);
  };

  const stepDeckItem = (delta: number) => {
    if (filteredItems.length === 0) return;
    const curIdx = filteredItems.findIndex((i) => i.id === activeItemId);
    const nextIdx = curIdx === -1 ? 0 : (curIdx + delta + filteredItems.length) % filteredItems.length;
    selectLibraryItemForPractice(filteredItems[nextIdx]);
  };

  // --- Create / Update / Delete Word or Phrase in Database ---
  const openCreateModal = (defaultType: 'word' | 'phrase' = 'phrase') => {
    setEditingItem(null);
    setFormText('');
    setFormType(defaultType);
    setFormLang(selectedLang === 'all' ? 'en' : selectedLang);
    setFormDifficulty('Beginner');
    setFormCategory('Daily Essentials');
    setFormFocusPhoneme('');
    setFormTip('');
    setShowItemModal(true);
  };

  const openEditModal = (item: LibraryItem) => {
    setEditingItem(item);
    setFormText(item.text);
    setFormType(item.item_type);
    setFormLang(item.language);
    setFormDifficulty(
      (item.difficulty as 'Beginner' | 'Intermediate' | 'Advanced') || 'Beginner'
    );
    setFormCategory(item.category || 'Daily Essentials');
    setFormFocusPhoneme(item.focus_phoneme || '');
    setFormTip(item.meaning_or_tip || '');
    setShowItemModal(true);
  };

  const handleSaveLibraryItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanText = formText.trim();
    if (!cleanText) return;
    setSavingItem(true);

    const inferredType: 'word' | 'phrase' =
      cleanText.split(/\s+/).length === 1 ? 'word' : formType;

    const payload: LibraryItemCreateInput = {
      text: cleanText,
      item_type: inferredType,
      language: formLang,
      difficulty: formDifficulty,
      category: formCategory,
      focus_phoneme: formFocusPhoneme.trim(),
      meaning_or_tip: formTip.trim(),
    };

    try {
      if (editingItem) {
        const res = await fetch(`${apiBase}/api/v1/library/items/${editingItem.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (res.ok) {
          const updated: LibraryItem = await res.json();
          const next = libraryItems.map((it) => (it.id === updated.id ? updated : it));
          setLibraryItems(next);
          saveFallbackLibrary(next);
          setShowItemModal(false);
          setSavingItem(false);
          return;
        }
      } else {
        const res = await fetch(`${apiBase}/api/v1/library/items`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (res.ok) {
          const created: LibraryItem = await res.json();
          const next = [...libraryItems, created];
          setLibraryItems(next);
          saveFallbackLibrary(next);
          setShowItemModal(false);
          setSavingItem(false);
          selectLibraryItemForPractice(created);
          return;
        }
      }
    } catch {}

    // Client-side fallback if remote container hasn't restarted with /api/v1/library yet
    let ipa = '';
    let wordsBreakdown: any[] = [];
    try {
      const pRes = await fetch(
        `${apiBase}/api/v1/pronunciation/phonemize?text=${encodeURIComponent(cleanText)}&language=${encodeURIComponent(formLang)}`
      );
      if (pRes.ok) {
        const pData = await pRes.json();
        wordsBreakdown = pData.words || [];
        ipa = wordsBreakdown.map((w: any) => w.expected_ipa).join(' ');
      }
    } catch {}

    if (editingItem) {
      const updated: LibraryItem = {
        ...editingItem,
        text: cleanText,
        item_type: inferredType,
        language: formLang,
        difficulty: formDifficulty,
        category: formCategory,
        focus_phoneme: formFocusPhoneme.trim(),
        meaning_or_tip: formTip.trim(),
        expected_ipa: ipa || editingItem.expected_ipa,
        words_breakdown: wordsBreakdown.length > 0 ? wordsBreakdown : editingItem.words_breakdown,
      };
      const next = libraryItems.map((it) => (it.id === updated.id ? updated : it));
      setLibraryItems(next);
      saveFallbackLibrary(next);
    } else {
      const nextId = libraryItems.reduce((max, it) => Math.max(max, it.id), 0) + 1;
      const created: LibraryItem = {
        id: nextId,
        text: cleanText,
        item_type: inferredType,
        language: formLang,
        difficulty: formDifficulty,
        category: formCategory,
        focus_phoneme: formFocusPhoneme.trim(),
        meaning_or_tip: formTip.trim(),
        expected_ipa: ipa,
        words_breakdown: wordsBreakdown,
        best_score: 0,
        attempts_count: 0,
        created_at: new Date().toISOString(),
      };
      const next = [...libraryItems, created];
      setLibraryItems(next);
      saveFallbackLibrary(next);
      selectLibraryItemForPractice(created);
    }

    setShowItemModal(false);
    setSavingItem(false);
  };

  const handleDeleteLibraryItem = async (id: number) => {
    try {
      await fetch(`${apiBase}/api/v1/library/items/${id}`, { method: 'DELETE' });
    } catch {}
    const next = libraryItems.filter((it) => it.id !== id);
    setLibraryItems(next);
    saveFallbackLibrary(next);
  };

  // --- Speak Phrase or Word via Coach TTS ---
  const speakCoachPhrase = (customText?: string, onFinish?: () => void) => {
    const textToSpeak = (customText || referenceText).trim();
    if (!textToSpeak) return;
    window.speechSynthesis.cancel();

    const u = new SpeechSynthesisUtterance(textToSpeak);
    u.lang = selectedLang === 'all' ? 'en' : selectedLang;
    u.rate = speechSpeed;

    const allWords = assessResult?.words || previewWords;
    const singleIdx = customText ? allWords.findIndex((item) => item.word === textToSpeak) : -1;
    const words =
      customText && singleIdx !== -1
        ? [{ word: allWords[singleIdx], idx: singleIdx }]
        : allWords.map((word, idx) => ({ word, idx }));
    const approxMs = Math.max(customText ? 420 : 900, (words.length * 360) / speechSpeed);
    const stepMs = approxMs / Math.max(1, words.length);
    const timers: number[] = [];

    u.onstart = () => {
      setHasListened(true);
      if (avatarRuntimeRef.current) {
        avatarRuntimeRef.current.setActivity('speaking');
        avatarRuntimeRef.current.setExpression('happy', 0.65);
      }
      setCoachBubble(`🔊 Listen closely to my rhythm: "<strong>${textToSpeak}</strong>"`);
      words.forEach(({ word, idx }, seqIdx) => {
        const tid = window.setTimeout(() => {
          setSpeakingWordIdx(idx);
          animateWordVisemes(word, stepMs * 0.85);
        }, seqIdx * stepMs);
        timers.push(tid);
      });
    };

    u.onend = () => {
      timers.forEach((t) => window.clearTimeout(t));
      stopLipSync();
      setSpeakingWordIdx(null);
      if (avatarRuntimeRef.current) {
        avatarRuntimeRef.current.setActivity('idle');
        setAvatarViseme('neutral');
      }
      setCoachBubble('✨ Nice! Tap <strong>I’m ready to speak</strong> when you want to try.');
      if (onFinish) onFinish();
    };

    window.speechSynthesis.speak(u);
  };

  // --- Guided 3-2-1 Countdown Practice ---
  const startGuidedPractice = () => {
    if (isRecording) return;
    speakCoachPhrase(undefined, () => {
      let count = 3;
      setCountdownValue(count);
      triggerTone(440, 0.08);
      const iv = window.setInterval(() => {
        count -= 1;
        if (count > 0) {
          setCountdownValue(count);
          triggerTone(440, 0.08);
        } else {
          window.clearInterval(iv);
          setCountdownValue(null);
          triggerTone(880, 0.14);
          startRecording();
        }
      }, 650);
    });
  };

  // --- Play My Voice (Karaoke Word Sync + Slice Playback) ---
  const playMyVoice = () => {
    if (!recordedAudioUrl) return;
    if (myVoiceAudioRef.current) {
      myVoiceAudioRef.current.pause();
      myVoiceAudioRef.current = null;
    }
    if (myVoiceTimerRef.current) {
      window.clearInterval(myVoiceTimerRef.current);
      myVoiceTimerRef.current = null;
    }

    const audio = new Audio(recordedAudioUrl);
    myVoiceAudioRef.current = audio;
    setIsPlayingMyVoice(true);
    const words = assessResult?.words || [];

    audio.onplay = () => {
      if (avatarRuntimeRef.current) {
        avatarRuntimeRef.current.setActivity('listening');
      }
      setCoachBubble('🎧 Replaying your recording — watch each word light up!');
      // The mouth follows the audio itself (pause, seek and replay stay in sync); the timer only lights up the active word.
      const runtime = avatarRuntimeRef.current;
      if (runtime?.speakIPA) {
        void runtime.speakIPA('', { timings: phonemeTimings(words), clock: () => audio.currentTime * 1000 });
      }
      myVoiceTimerRef.current = window.setInterval(() => {
        const curMs = audio.currentTime * 1000;
        const activeIdx = words.findIndex(
          (w) =>
            typeof w.start_ms === 'number' &&
            typeof w.end_ms === 'number' &&
            curMs >= w.start_ms &&
            curMs <= w.end_ms + 70
        );
        if (activeIdx !== -1) setSpeakingWordIdx(activeIdx);
      }, 35);
    };

    const cleanup = () => {
      if (myVoiceTimerRef.current) {
        window.clearInterval(myVoiceTimerRef.current);
        myVoiceTimerRef.current = null;
      }
      setSpeakingWordIdx(null);
      setIsPlayingMyVoice(false);
      stopLipSync();
      setAvatarViseme('neutral');
    };

    audio.onended = cleanup;
    audio.onpause = cleanup;
    audio.play();
  };

  const playSelectedWordSlice = (wordObj: WordItem, idx: number) => {
    const samples = recordedSamplesRef.current;
    if (
      !samples ||
      typeof wordObj.start_ms !== 'number' ||
      typeof wordObj.end_ms !== 'number'
    ) {
      playMyVoice();
      return;
    }
    const startSample = Math.max(0, Math.floor((wordObj.start_ms / 1000) * 16000) - 480);
    const endSample = Math.min(
      samples.length,
      Math.ceil((wordObj.end_ms / 1000) * 16000) + 640
    );
    const slice = samples.slice(startSample, Math.max(startSample + 320, endSample));
    const blob = encodeMono16kWav(slice, 16000);
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    setSpeakingWordIdx(idx);
    const runtime = avatarRuntimeRef.current;
    const timings = phonemeTimings([wordObj]);
    if (runtime?.speakIPA && timings.length > 0) {
      // the slice starts a little before the word, so shift the audio clock onto the recording's timeline
      const sliceStartMs = (startSample / 16000) * 1000;
      void runtime.speakIPA('', { timings, clock: () => sliceStartMs + audio.currentTime * 1000 });
    } else {
      animateWordVisemes(wordObj, Math.max(260, wordObj.end_ms - wordObj.start_ms));
    }
    audio.onended = () => {
      setSpeakingWordIdx(null);
      stopLipSync();
      URL.revokeObjectURL(url);
    };
    audio.play();
  };

  // --- Start & Stop Microphone Recording ---
  const startRecording = async () => {
    try {
      setErrorMsg(null);
      setShowResultPopup(false);
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const inRate = ctx.sampleRate;
      chunksRef.current = [];
      speechDetectedRef.current = false;
      silentFramesRef.current = 0;

      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(2048, 1, 1);

      processor.onaudioprocess = (e) => {
        if (!isRecordingRef.current) return;
        const ch = e.inputBuffer.getChannelData(0);
        chunksRef.current.push(new Float32Array(ch));

        let sum = 0;
        for (let i = 0; i < ch.length; i++) sum += ch[i] * ch[i];
        const rms = Math.sqrt(sum / ch.length);
        setLiveMicLevel(Math.min(100, Math.round(rms * 420)));

        if (rms > 0.024) {
          speechDetectedRef.current = true;
          silentFramesRef.current = 0;
        } else if (speechDetectedRef.current) {
          silentFramesRef.current += 1;
          const framesFor950ms = Math.ceil((0.95 * inRate) / 2048);
          if (autoStopVad && silentFramesRef.current >= framesFor950ms) {
            stopRecordingAndScore();
          }
        }
      };

      source.connect(processor);
      processor.connect(ctx.destination);

      mediaStreamRef.current = stream;
      audioCtxRef.current = ctx;
      processorRef.current = processor;
      isRecordingRef.current = true;
      setIsRecording(true);
      triggerTone(660, 0.07);

      if (avatarRuntimeRef.current) {
        avatarRuntimeRef.current.setActivity('listening');
        avatarRuntimeRef.current.setHeadTurn(0.1);
      }
      setCoachBubble('👂 Listening... Speak clearly, and I will score automatically when you finish!');
    } catch (err: any) {
      setErrorMsg(`Microphone access needed: ${err?.message || 'Please allow microphone access'}`);
    }
  };

  const stopRecordingAndScore = async () => {
    if (!isRecordingRef.current) return;
    isRecordingRef.current = false;
    setIsRecording(false);
    setLiveMicLevel(0);
    triggerTone(440, 0.07);

    const inRate = audioCtxRef.current?.sampleRate || 48000;
    if (processorRef.current) processorRef.current.disconnect();
    if (mediaStreamRef.current) mediaStreamRef.current.getTracks().forEach((t) => t.stop());
    if (audioCtxRef.current) {
      try {
        await audioCtxRef.current.close();
      } catch {}
    }

    const merged = mergeBuffers(chunksRef.current);
    const ds16k = downsampleBuffer(merged, inRate, 16000);
    const trimmed = trimSilenceClientSide(ds16k, 16000);
    recordedSamplesRef.current = trimmed;
    const wavBlob = encodeMono16kWav(trimmed, 16000);
    if (recordedAudioUrl) URL.revokeObjectURL(recordedAudioUrl);
    setRecordedAudioUrl(URL.createObjectURL(wavBlob));
    await submitAudioForAssessment(wavBlob, 'recording_16k.wav');
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    const { wavBlob } = await normalizeUploadedAudioFile(file);
    if (recordedAudioUrl) URL.revokeObjectURL(recordedAudioUrl);
    setRecordedAudioUrl(URL.createObjectURL(wavBlob));
    await submitAudioForAssessment(wavBlob, 'uploaded_16k.wav');
  };

  // Decode any browser-supported audio file (.wav, .mp3, .m4a, .webm, .ogg) into 16kHz mono WAV
  const normalizeUploadedAudioFile = async (
    file: File
  ): Promise<{ wavBlob: Blob; samples16k: Float32Array | null }> => {
    try {
      const arrayBuf = await file.arrayBuffer();
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const decoded = await ctx.decodeAudioData(arrayBuf);
      const raw = decoded.getChannelData(0);
      const ds16k = downsampleBuffer(raw, decoded.sampleRate, 16000);
      const trimmed = trimSilenceClientSide(ds16k, 16000);
      await ctx.close();
      recordedSamplesRef.current = trimmed;
      return { wavBlob: encodeMono16kWav(trimmed, 16000), samples16k: trimmed };
    } catch {
      return { wavBlob: file, samples16k: null };
    }
  };

  // Shared helper to transcribe a 16kHz WAV blob (either Transcribe Only or Transcribe + Score)
  const transcribeOrScoreWavBlob = async (
    wavBlob: Blob,
    filename: string,
    alsoScorePronunciation: boolean
  ) => {
    setIsAnalyzing(true);
    setErrorMsg(null);
    const t0 = performance.now();

    try {
      if (recordedAudioUrl) URL.revokeObjectURL(recordedAudioUrl);
      setRecordedAudioUrl(URL.createObjectURL(wavBlob));

      const cleanLang = selectedLang === 'all' ? 'auto' : selectedLang;
      const fd = new FormData();
      fd.append('audio', wavBlob, filename);
      fd.append('language', cleanLang);

      if (alsoScorePronunciation) {
        const res = await fetch(`${apiBase}/api/v1/pronunciation/free-assess`, {
          method: 'POST',
          body: fd,
        });
        const elapsed = Math.round(performance.now() - t0);
        setLatencyMs(elapsed);

        const minWait = Math.max(0, 700 - (performance.now() - t0));
        if (minWait > 0) await new Promise((r) => window.setTimeout(r, minWait));

        const data = await res.json();
        if (!res.ok) {
          setErrorMsg(data?.detail || 'Could not transcribe audio.');
          return;
        }
        if (data.detected_transcript) {
          pass1CommittedRef.current = [data.detected_transcript];
          setLiveSttFinalList([data.detected_transcript]);
          setLiveSttInterim('');
          setLastWhisperText(data.detected_transcript);
          setLastSttSource(`🧠 Our server · ${elapsed}ms`);
          if (typeof data.stt_confidence === 'number') {
            setLiveSttConfidence(data.stt_confidence);
          }
          setReferenceText(data.detected_transcript);
          setAssessResult({
            overall_score: data.overall_score,
            metrics: data.metrics,
            words: data.words,
            connected_speech: data.connected_speech || computeClientConnectedSpeech(data.words),
          });
          setShowResultPopup(true);
        }
      } else {
        let res = await fetch(`${apiBase}/api/v1/stt/transcribe`, {
          method: 'POST',
          body: fd,
        });
        if (res.status === 404) {
          const fd2 = new FormData();
          fd2.append('audio', wavBlob, filename);
          fd2.append('language', cleanLang);
          res = await fetch(`${apiBase}/api/v1/pronunciation/free-assess`, {
            method: 'POST',
            body: fd2,
          });
        }
        const elapsed = Math.round(performance.now() - t0);
        setLatencyMs(elapsed);

        const data = await res.json();
        if (!res.ok) {
          setErrorMsg(data?.detail || 'Could not transcribe audio.');
          return;
        }
        const text = data.transcript || data.detected_transcript || '';
        const conf =
          typeof data.confidence === 'number'
            ? data.confidence
            : typeof data.stt_confidence === 'number'
            ? data.stt_confidence
            : null;
        if (text) {
          pass1CommittedRef.current = [text];
          setLiveSttFinalList([text]);
          setLiveSttInterim('');
          setLastWhisperText(text);
          setLastSttSource(`🧠 Our server · ${elapsed}ms`);
          if (conf !== null) setLiveSttConfidence(conf);
        } else {
          setErrorMsg('No clear speech detected in the audio.');
        }
      }
    } catch (err: any) {
      setErrorMsg(`Transcription error: ${err?.message || 'Failed to process audio'}`);
    } finally {
      setIsAnalyzing(false);
    }
  };

  // Upload Audio in Live STT Tab (either Transcribe Only or Transcribe + Score Pronunciation)
  const handleSttFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    alsoScorePronunciation: boolean
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    const { wavBlob } = await normalizeUploadedAudioFile(file);
    await transcribeOrScoreWavBlob(wavBlob, 'uploaded_stt_16k.wav', alsoScorePronunciation);
  };

  const getBcp47Locale = (lang: string): string => {
    const map: Record<string, string> = {
      de: 'de-DE',
      en: 'en-US',
      'en-gb': 'en-GB',
      es: 'es-ES',
      fr: 'fr-FR',
      it: 'it-IT',
      pt: 'pt-BR',
      nl: 'nl-NL',
      pl: 'pl-PL',
      sv: 'sv-SE',
      tr: 'tr-TR',
      ru: 'ru-RU',
      hi: 'hi-IN',
      bn: 'bn-BD',
      ta: 'ta-IN',
      te: 'te-IN',
      mr: 'mr-IN',
      gu: 'gu-IN',
      ur: 'ur-PK',
      ar: 'ar-SA',
      ja: 'ja-JP',
      zh: 'zh-CN',
      ko: 'ko-KR',
      id: 'id-ID',
      vi: 'vi-VN',
      uk: 'uk-UA',
      el: 'el-GR',
    };
    return map[lang] || 'de-DE';
  };

  // Helper to start resilient Pass-1 Browser SpeechRecognition that commits isFinal directly
  // and auto-restarts on silence timeouts without losing interim or final sentences.
  const startBrowserPass1Recognizer = (
    langCode: string,
    isActiveGetter: () => boolean,
    onFinalCommitted?: (text: string) => void,
    onInterimUpdated?: (text: string) => void
  ) => {
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) return null;

    try {
      const rec = new SpeechRec();
      rec.lang = getBcp47Locale(langCode);
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      rec.onresult = (event: any) => {
        let interimStr = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          const transcript = (res[0]?.transcript || '').trim();
          const conf =
            typeof res[0]?.confidence === 'number' && res[0].confidence > 0
              ? res[0].confidence
              : 0.94;
          if (!transcript) continue;

          if (res.isFinal) {
            const curList = pass1CommittedRef.current;
            if (curList.length === 0 || curList[curList.length - 1] !== transcript) {
              pass1CommittedRef.current = [...curList, transcript];
            }
            pass1InterimRef.current = '';
            setLiveSttFinalList([...pass1CommittedRef.current]);
            setLiveSttInterim('');
            setLiveSttConfidence(conf);
            setLastBrowserText(pass1CommittedRef.current.join(' '));
            setLastSttSource('⚡ Your browser');
            if (onFinalCommitted) onFinalCommitted(transcript);
          } else {
            interimStr += (interimStr ? ' ' : '') + transcript;
          }
        }
        if (interimStr) {
          pass1InterimRef.current = interimStr;
          setLiveSttInterim(interimStr);
          if (onInterimUpdated) onInterimUpdated(interimStr);
        }
      };

      rec.onerror = (ev: any) => {
        if (ev?.error === 'not-allowed' || ev?.error === 'service-not-allowed') {
          browserSttRef.current = null;
        }
      };

      rec.onend = () => {
        if (isActiveGetter() && browserSttRef.current === rec) {
          window.setTimeout(() => {
            if (isActiveGetter() && browserSttRef.current === rec) {
              try {
                rec.start();
              } catch {}
            }
          }, 120);
        }
      };

      rec.start();
      browserSttRef.current = rec;
      return rec;
    } catch {
      return null;
    }
  };

  const stopBrowserPass1Recognizer = async () => {
    const rec = browserSttRef.current;
    browserSttRef.current = null;
    if (rec) {
      try {
        rec.onend = null;
        rec.stop();
      } catch {}
      // Wait 180ms so the browser's final onresult event after rec.stop() is delivered
      await new Promise((r) => window.setTimeout(r, 180));
    }
  };

  // Record a Voice Clip in Live STT Tab to Transcribe (or Transcribe & Score)
  const startSttClipRecording = async () => {
    try {
      setErrorMsg(null);
      pass1InterimRef.current = '';
      wsFinalSegmentsRef.current = [];
      setLiveSttInterim('');
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const inRate = ctx.sampleRate;
      liveSttChunksRef.current = [];

      // Open live WebSocket stream to Nemotron 3.5 so even "Record a clip" shows live server words!
      const cleanLang = selectedLang === 'all' ? 'auto' : selectedLang;
      let ws: WebSocket | null = null;
      let wsReady = false;
      let lastChunkSendTs = performance.now();

      if (sttEngineMode !== 'browser_only') {
        try {
          const base = apiBase || window.location.origin;
          const wsProtocol = base.startsWith('https') ? 'wss:' : 'ws:';
          const wsHost = base.replace(/^https?:\/\//, '');
          const wsUrl = `${wsProtocol}//${wsHost}/ws/transcribe?lang=${encodeURIComponent(cleanLang)}`;
          ws = new WebSocket(wsUrl);
          ws.binaryType = 'arraybuffer';
          liveWsRef.current = ws;

          ws.onopen = () => {
            wsReady = true;
          };
          ws.onmessage = (msgEv) => {
            try {
              const data = JSON.parse(msgEv.data);
              const t = (data.transcript || '').trim();
              if (!t) return;
              const rtt = Math.max(18, Math.round(performance.now() - lastChunkSendTs));
              setLatencyMs(rtt);
              if (typeof data.confidence === 'number') {
                setLiveSttConfidence(data.confidence);
              }
              if (data.type === 'interim') {
                const fullServerPreview = [...wsFinalSegmentsRef.current, t].join(' ').trim();
                setLastWhisperText(fullServerPreview);
                setLiveSttInterim(t);
                setLastSttSource(`🧠 Live from our server · ${rtt}ms`);
              } else if (data.type === 'final') {
                const curWs = wsFinalSegmentsRef.current;
                if (curWs.length === 0 || curWs[curWs.length - 1] !== t) {
                  wsFinalSegmentsRef.current = [...curWs, t];
                }
                const fullServerText = wsFinalSegmentsRef.current.join(' ').trim();
                setLastWhisperText(fullServerText);
                pass1CommittedRef.current = [...wsFinalSegmentsRef.current];
                pass1InterimRef.current = '';
                setLiveSttFinalList([...pass1CommittedRef.current]);
                setLiveSttInterim('');
                setLastSttSource(`🧠 Live from our server · ${rtt}ms`);
              }
            } catch {}
          };
          ws.onerror = () => {
            wsReady = false;
          };
          ws.onclose = () => {
            wsReady = false;
          };
        } catch {
          ws = null;
        }
      }

      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(2048, 1, 1);
      let pcm16SendAccumulator: Float32Array[] = [];
      let pcm16SendSamples = 0;

      processor.onaudioprocess = (e) => {
        if (!isSttClipRef.current) return;
        const ch = new Float32Array(e.inputBuffer.getChannelData(0));
        liveSttChunksRef.current.push(ch);

        let sum = 0;
        for (let i = 0; i < ch.length; i++) sum += ch[i] * ch[i];
        const rms = Math.sqrt(sum / ch.length);
        setLiveMicLevel(Math.min(100, Math.round(rms * 420)));

        if (ws && wsReady && ws.readyState === WebSocket.OPEN) {
          const ds16k = downsampleBuffer(ch, inRate, 16000);
          pcm16SendAccumulator.push(ds16k);
          pcm16SendSamples += ds16k.length;
          if (pcm16SendSamples >= 1600) {
            const floatSamples = mergeBuffers(pcm16SendAccumulator);
            pcm16SendAccumulator = [];
            pcm16SendSamples = 0;
            const pcm16 = new Int16Array(floatSamples.length);
            for (let i = 0; i < floatSamples.length; i++) {
              const s = Math.max(-1, Math.min(1, floatSamples[i]));
              pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
            }
            lastChunkSendTs = performance.now();
            ws.send(pcm16.buffer);
          }
        }
      };

      source.connect(processor);
      processor.connect(ctx.destination);

      mediaStreamRef.current = stream;
      audioCtxRef.current = ctx;
      processorRef.current = processor;
      isSttClipRef.current = true;
      setIsSttRecordingClip(true);
      triggerTone(660, 0.07);

      if (sttEngineMode !== 'whisper_only') {
        startBrowserPass1Recognizer(selectedLang, () => isSttClipRef.current);
      }
    } catch (err: any) {
      setErrorMsg(`Microphone error: ${err?.message || 'Please allow microphone access'}`);
    }
  };

  const stopSttClipRecording = async (alsoScorePronunciation: boolean) => {
    if (!isSttClipRef.current) return;
    isSttClipRef.current = false;
    setIsSttRecordingClip(false);
    setLiveMicLevel(0);
    triggerTone(440, 0.07);
    await stopBrowserPass1Recognizer();
    if (liveWsRef.current) {
      const ws = liveWsRef.current;
      liveWsRef.current = null;
      if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({ type: 'flush' }));
          await new Promise((r) => window.setTimeout(r, 220));
          ws.close();
        } catch {}
      }
    }

    const inRate = audioCtxRef.current?.sampleRate || 48000;
    if (processorRef.current) processorRef.current.disconnect();
    if (mediaStreamRef.current) mediaStreamRef.current.getTracks().forEach((t) => t.stop());
    if (audioCtxRef.current) {
      try {
        await audioCtxRef.current.close();
      } catch {}
    }

    const merged = mergeBuffers(liveSttChunksRef.current);
    if (merged.length < 1600) {
      setErrorMsg('Recording was too short. Please speak for at least 1 second.');
      return;
    }
    const ds16k = downsampleBuffer(merged, inRate, 16000);
    const trimmed = trimSilenceClientSide(ds16k, 16000);
    recordedSamplesRef.current = trimmed;
    const wavBlob = encodeMono16kWav(trimmed, 16000);
    if (recordedAudioUrl) URL.revokeObjectURL(recordedAudioUrl);
    setRecordedAudioUrl(URL.createObjectURL(wavBlob));

    if (sttEngineMode === 'whisper_only') {
      const wsCaptured = wsFinalSegmentsRef.current.join(' ').trim();
      if (wsCaptured && !alsoScorePronunciation) {
        return;
      }
      if (wsCaptured && alsoScorePronunciation) {
        setReferenceText(wsCaptured);
        await submitAudioForAssessment(wavBlob, 'recorded_stt_16k.wav');
        return;
      }
      await transcribeOrScoreWavBlob(wavBlob, 'recorded_stt_16k.wav', alsoScorePronunciation);
      return;
    }

    if (pass1InterimRef.current.trim()) {
      pass1CommittedRef.current = [...pass1CommittedRef.current, pass1InterimRef.current.trim()];
      pass1InterimRef.current = '';
      setLiveSttFinalList([...pass1CommittedRef.current]);
      setLiveSttInterim('');
      setLastBrowserText(pass1CommittedRef.current.join(' '));
      setLastSttSource('⚡ Your browser');
    }

    // In Hybrid mode on Record to Transcribe, also run Server Whisper in the background so you can see both!
    if (sttEngineMode === 'hybrid') {
      const cleanLang = selectedLang === 'all' ? 'auto' : selectedLang;
      const fd = new FormData();
      fd.append('audio', wavBlob, 'recorded_stt_16k.wav');
      fd.append('language', cleanLang);
      const t0 = performance.now();
      setIsPass2Verifying(true);
      fetch(`${apiBase}/api/v1/stt/transcribe`, { method: 'POST', body: fd })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          const elapsed = Math.round(performance.now() - t0);
          setLatencyMs(elapsed);
          const wText = (d?.transcript || d?.detected_transcript || '').trim();
          if (wText) {
            setLastWhisperText(wText);
            const preferPass1 = ['bn', 'ta', 'te', 'mr', 'gu', 'ur', 'hi'].includes(cleanLang);
            if (!preferPass1 || !pass1CommittedRef.current.join(' ').trim()) {
              pass1CommittedRef.current = [wText];
              setLiveSttFinalList([wText]);
              setLastSttSource(`🧠 Double-checked by our server · ${elapsed}ms`);
            } else {
              setLastSttSource(
                `🔄 Both versions heard (${elapsed}ms) shown below`
              );
            }
          }
        })
        .catch(() => {})
        .finally(() => setIsPass2Verifying(false));
    }

    const capturedText = pass1CommittedRef.current.join(' ').trim();
    if (capturedText && !alsoScorePronunciation) {
      return;
    }
    if (capturedText && alsoScorePronunciation) {
      setReferenceText(capturedText);
      await submitAudioForAssessment(wavBlob, 'recorded_stt_16k.wav');
      return;
    }

    await transcribeOrScoreWavBlob(wavBlob, 'recorded_stt_16k.wav', alsoScorePronunciation);
  };

  const verifyUtteranceWithWhisperPass2 = async (
    utteranceSamples16k: Float32Array,
    lang: string,
    pass1Draft: string
  ) => {
    const cleanDraft = pass1Draft.trim();
    const cleanLang = lang === 'all' ? 'de' : lang;
    // For low-resource Whisper scripts (like Bengali/Indic) where Pass-1 native browser ASR
    // already captured a clean script transcript, lock in Pass-1 immediately and only use
    // Whisper Pass-2 when Pass-1 is empty or when Whisper has high confidence (>= 0.80).
    const commitFinalSentence = (textToCommit: string, confVal = 0.94) => {
      const clean = textToCommit.trim();
      if (!clean) return;
      const cur = pass1CommittedRef.current;
      if (cur.length === 0 || cur[cur.length - 1] !== clean) {
        pass1CommittedRef.current = [...cur, clean];
      }
      pass1InterimRef.current = '';
      setLiveSttFinalList([...pass1CommittedRef.current]);
      setLiveSttInterim('');
      setLiveSttConfidence(confVal);
    };

    if (sttEngineMode === 'browser_only') {
      if (cleanDraft) {
        commitFinalSentence(cleanDraft, 0.94);
        setLastBrowserText(pass1CommittedRef.current.join(' '));
        setLastSttSource('⚡ Your browser');
      }
      return;
    }

    if (utteranceSamples16k.length < 2400) {
      if (cleanDraft) commitFinalSentence(cleanDraft, 0.92);
      return;
    }

    setIsPass2Verifying(true);
    const t0 = performance.now();
    try {
      const wavBlob = encodeMono16kWav(utteranceSamples16k, 16000);
      const fd = new FormData();
      fd.append('audio', wavBlob, 'utterance_16k.wav');
      fd.append('language', cleanLang);

      let res = await fetch(`${apiBase}/api/v1/stt/transcribe`, {
        method: 'POST',
        body: fd,
      });
      if (res.status === 404) {
        const fd2 = new FormData();
        fd2.append('audio', wavBlob, 'utterance_16k.wav');
        fd2.append('language', cleanLang);
        res = await fetch(`${apiBase}/api/v1/pronunciation/free-assess`, {
          method: 'POST',
          body: fd2,
        });
      }

      const elapsed = Math.round(performance.now() - t0);
      setLatencyMs(elapsed);

      if (res.ok) {
        const data = await res.json();
        const whisperText = (data.transcript || data.detected_transcript || '').trim();
        const conf =
          typeof data.confidence === 'number'
            ? data.confidence
            : typeof data.stt_confidence === 'number'
            ? data.stt_confidence
            : 0.92;
        if (whisperText) {
          setLastWhisperText((prev) => (prev ? `${prev} ${whisperText}` : whisperText));
          const preferPass1 =
            sttEngineMode === 'hybrid' &&
            ['bn', 'ta', 'te', 'mr', 'gu', 'ur', 'hi'].includes(cleanLang) &&
            (cleanDraft.length > 1 || pass1CommittedRef.current.length > 0);

          if (!preferPass1) {
            commitFinalSentence(whisperText, conf);
            setLastSttSource(`🧠 Double-checked by our server · ${elapsed}ms`);
          } else {
            if (cleanDraft) commitFinalSentence(cleanDraft, 0.94);
            setLastSttSource(
              `🔄 Both versions heard (${elapsed}ms) shown below`
            );
          }
          setIsPass2Verifying(false);
          return;
        }
      }
    } catch {}
    // Fallback: commit Pass-1 draft if present
    if (cleanDraft) {
      commitFinalSentence(cleanDraft, 0.9);
      setLastSttSource('⚡ Your browser');
    }
    setIsPass2Verifying(false);
  };

  const startLiveSttStream = async () => {
    try {
      setErrorMsg(null);
      setLiveSttInterim('');
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const inRate = ctx.sampleRate;
      liveSttChunksRef.current = [];

      // Pass 1: Launch Resilient Instant Browser Streaming Recognizer (<30ms word-by-word preview)
      let latestPass1Draft = '';
      if (sttEngineMode !== 'whisper_only') {
        startBrowserPass1Recognizer(
          selectedLang,
          () => isLiveSttRef.current,
          () => {
            latestPass1Draft = '';
          },
          (interim) => {
            latestPass1Draft = interim;
          }
        );
      }

      // Pass 2: True Real-Time Binary WebSocket Streaming (/ws/transcribe) to Nemotron 3.5 0.6B (160ms INT8)
      const cleanLang = selectedLang === 'all' ? 'auto' : selectedLang;
      wsFinalSegmentsRef.current = [];
      let ws: WebSocket | null = null;
      let wsReady = false;
      let lastChunkSendTs = performance.now();

      if (sttEngineMode !== 'browser_only') {
        try {
          const base = apiBase || window.location.origin;
          const wsProtocol = base.startsWith('https') ? 'wss:' : 'ws:';
          const wsHost = base.replace(/^https?:\/\//, '');
          const wsUrl = `${wsProtocol}//${wsHost}/ws/transcribe?lang=${encodeURIComponent(cleanLang)}`;
          ws = new WebSocket(wsUrl);
          ws.binaryType = 'arraybuffer';
          liveWsRef.current = ws;

          ws.onopen = () => {
            wsReady = true;
          };
          ws.onmessage = (msgEv) => {
            try {
              const data = JSON.parse(msgEv.data);
              const t = (data.transcript || '').trim();
              if (!t) return;
              const rtt = Math.max(18, Math.round(performance.now() - lastChunkSendTs));
              setLatencyMs(rtt);
              if (typeof data.confidence === 'number') {
                setLiveSttConfidence(data.confidence);
              }

              if (data.type === 'interim') {
                const fullServerPreview = [...wsFinalSegmentsRef.current, t].join(' ').trim();
                setLastWhisperText(fullServerPreview);
                setLiveSttInterim(t);
                setLastSttSource(`🧠 Live from our server · ${rtt}ms`);
              } else if (data.type === 'final') {
                const curWs = wsFinalSegmentsRef.current;
                if (curWs.length === 0 || curWs[curWs.length - 1] !== t) {
                  wsFinalSegmentsRef.current = [...curWs, t];
                }
                const fullServerText = wsFinalSegmentsRef.current.join(' ').trim();
                setLastWhisperText(fullServerText);

                const preferPass1 =
                  sttEngineMode === 'hybrid' &&
                  ['bn', 'ta', 'te', 'mr', 'gu', 'ur'].includes(cleanLang) &&
                  pass1CommittedRef.current.length > 0;

                if (!preferPass1) {
                  pass1CommittedRef.current = [...wsFinalSegmentsRef.current];
                  pass1InterimRef.current = '';
                  setLiveSttFinalList([...pass1CommittedRef.current]);
                  setLiveSttInterim('');
                  setLastSttSource(`🧠 Live from our server · ${rtt}ms`);
                } else {
                  setLastSttSource(`🔄 Both versions heard (${rtt}ms) shown below`);
                }
              }
            } catch {}
          };
          ws.onerror = () => {
            wsReady = false;
          };
          ws.onclose = () => {
            wsReady = false;
          };
        } catch {
          ws = null;
        }
      }

      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(1024, 1, 1);
      let currentUtteranceChunks: Float32Array[] = [];
      let currentUtteranceSamples = 0;
      let pcm16SendAccumulator: Float32Array[] = [];
      let pcm16SendSamples = 0;
      let preRollRing: Float32Array[] = [];
      let speechActive = false;
      let silenceSamplesSinceSpeech = 0;
      let noiseFloor = 0.005;

      const sendPcm16OverWebSocket = (floatSamples: Float32Array) => {
        if (!ws || !wsReady || ws.readyState !== WebSocket.OPEN) return;
        const pcm16 = new Int16Array(floatSamples.length);
        for (let i = 0; i < floatSamples.length; i++) {
          const s = Math.max(-1, Math.min(1, floatSamples[i]));
          pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
        }
        lastChunkSendTs = performance.now();
        ws.send(pcm16.buffer);
      };

      const flushUtteranceToPass2 = () => {
        if (ws && wsReady && ws.readyState === WebSocket.OPEN) {
          if (pcm16SendSamples > 0) {
            sendPcm16OverWebSocket(mergeBuffers(pcm16SendAccumulator));
            pcm16SendAccumulator = [];
            pcm16SendSamples = 0;
          }
          lastChunkSendTs = performance.now();
          ws.send(JSON.stringify({ type: 'flush' }));
          currentUtteranceChunks = [];
          currentUtteranceSamples = 0;
          return;
        }
        if (currentUtteranceSamples < 2400) {
          currentUtteranceChunks = [];
          currentUtteranceSamples = 0;
          return;
        }
        const utteranceAudio = mergeBuffers(currentUtteranceChunks);
        const draftSnapshot = latestPass1Draft;
        latestPass1Draft = '';
        currentUtteranceChunks = [];
        currentUtteranceSamples = 0;

        verifyUtteranceWithWhisperPass2(utteranceAudio, selectedLang, draftSnapshot).finally(
          () => setIsPass2Verifying(false)
        );
      };

      processor.onaudioprocess = (e) => {
        if (!isLiveSttRef.current) return;
        const ch = new Float32Array(e.inputBuffer.getChannelData(0));

        let sum = 0;
        let zc = 0;
        for (let i = 0; i < ch.length; i++) {
          sum += ch[i] * ch[i];
          if (i > 0 && ch[i] >= 0 !== ch[i - 1] >= 0) zc++;
        }
        const rms = Math.sqrt(sum / ch.length);
        const zcr = zc / ch.length;
        setLiveMicLevel(Math.min(100, Math.round(rms * 450)));

        // Adaptive client-side VAD threshold
        if (!speechActive && rms < noiseFloor * 1.7) {
          noiseFloor = Math.max(0.0025, Math.min(0.016, 0.92 * noiseFloor + 0.08 * rms));
        }
        const vadThreshold = Math.max(0.01, noiseFloor * 2.3);
        const isSpeechFrame = rms >= vadThreshold && zcr < 0.42;

        const ds16k = downsampleBuffer(ch, inRate, 16000);

        // Always stream continuous 100ms PCM16 packets (1600 samples @ 16kHz) over WebSocket
        // when connected: Nemotron 3.5's cache-aware FastConformer-RNNT requires a continuous
        // waveform stream to advance its 560ms window and run built-in endpointing in real time!
        if (ws && wsReady && ws.readyState === WebSocket.OPEN) {
          pcm16SendAccumulator.push(ds16k);
          pcm16SendSamples += ds16k.length;
          if (pcm16SendSamples >= 1600) {
            sendPcm16OverWebSocket(mergeBuffers(pcm16SendAccumulator));
            pcm16SendAccumulator = [];
            pcm16SendSamples = 0;
          }
        }

        if (isSpeechFrame) {
          setVadVoiceActive(true);
          if (!speechActive && preRollRing.length > 0) {
            const preRoll = mergeBuffers(preRollRing);
            preRollRing = [];
            liveSttChunksRef.current.push(preRoll);
            currentUtteranceChunks.push(preRoll);
            currentUtteranceSamples += preRoll.length;
          }
          speechActive = true;
          silenceSamplesSinceSpeech = 0;
          liveSttChunksRef.current.push(ds16k);
          currentUtteranceChunks.push(ds16k);
          currentUtteranceSamples += ds16k.length;
        } else if (speechActive) {
          silenceSamplesSinceSpeech += ds16k.length;
          liveSttChunksRef.current.push(ds16k);
          currentUtteranceChunks.push(ds16k);
          currentUtteranceSamples += ds16k.length;

          // After ~500ms of silence (8000 samples @ 16kHz), mark VAD idle (and if WebSocket isn't active, flush to HTTP)
          if (silenceSamplesSinceSpeech >= 8000) {
            speechActive = false;
            silenceSamplesSinceSpeech = 0;
            setVadVoiceActive(false);
            if (!ws || !wsReady || ws.readyState !== WebSocket.OPEN) {
              flushUtteranceToPass2();
            }
          }
        } else {
          // Pure silence: maintain 160ms pre-roll ring buffer for local recording
          setVadVoiceActive(false);
          preRollRing.push(ds16k);
          if (preRollRing.length > 5) preRollRing.shift();
        }
      };

      source.connect(processor);
      processor.connect(ctx.destination);

      mediaStreamRef.current = stream;
      audioCtxRef.current = ctx;
      processorRef.current = processor;
      isLiveSttRef.current = true;
      setIsLiveSttStreaming(true);
      triggerTone(660, 0.07);
    } catch (err: any) {
      setErrorMsg(`Microphone error: ${err?.message || 'Please allow microphone access'}`);
    }
  };

  const stopLiveSttStream = async (andScorePronunciation = false) => {
    if (!isLiveSttRef.current) return;
    isLiveSttRef.current = false;
    setIsLiveSttStreaming(false);
    setVadVoiceActive(false);
    setLiveMicLevel(0);
    triggerTone(440, 0.07);

    await stopBrowserPass1Recognizer();
    if (liveWsRef.current) {
      const ws = liveWsRef.current;
      liveWsRef.current = null;
      if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({ type: 'flush' }));
          await new Promise((r) => window.setTimeout(r, 200));
          ws.close();
        } catch {}
      }
    }
    if (pass1InterimRef.current.trim()) {
      pass1CommittedRef.current = [...pass1CommittedRef.current, pass1InterimRef.current.trim()];
      pass1InterimRef.current = '';
      setLiveSttFinalList([...pass1CommittedRef.current]);
      setLiveSttInterim('');
      setLastBrowserText(pass1CommittedRef.current.join(' '));
      setLastSttSource('⚡ Your browser');
    }

    if (processorRef.current) processorRef.current.disconnect();
    if (mediaStreamRef.current) mediaStreamRef.current.getTracks().forEach((t) => t.stop());
    if (audioCtxRef.current) {
      try {
        await audioCtxRef.current.close();
      } catch {}
    }

    const merged16k = mergeBuffers(liveSttChunksRef.current);
    if (merged16k.length < 1600) return;
    const trimmed = trimSilenceClientSide(merged16k, 16000);
    recordedSamplesRef.current = trimmed;
    const wavBlob = encodeMono16kWav(trimmed, 16000);
    if (recordedAudioUrl) URL.revokeObjectURL(recordedAudioUrl);
    setRecordedAudioUrl(URL.createObjectURL(wavBlob));

    if (!andScorePronunciation) {
      // Only fallback to HTTP POST if neither WebSocket nor Browser captured any words
      if (pass1CommittedRef.current.length === 0 && wsFinalSegmentsRef.current.length === 0) {
        await transcribeOrScoreWavBlob(wavBlob, 'free_speech_16k.wav', false);
      }
      return;
    }

    if (andScorePronunciation) {
      const existingTranscript = [...liveSttFinalList, liveSttInterim].join(' ').trim();
      const cleanLang = selectedLang === 'all' ? 'auto' : selectedLang;
      // If we already have a verified transcript from Pass 1 / Pass 2, score directly against it
      // via Mode B (/api/v1/pronunciation/assess) so Wav2Vec2 + espeak-ng scores the exact words spoken!
      if (existingTranscript) {
        setReferenceText(existingTranscript);
        await submitAudioForAssessment(wavBlob, 'free_speech_16k.wav');
        return;
      }

      setIsAnalyzing(true);
      setErrorMsg(null);
      const t0 = performance.now();
      try {
        const fd = new FormData();
        fd.append('audio', wavBlob, 'free_speech_16k.wav');
        fd.append('language', cleanLang);

        const res = await fetch(`${apiBase}/api/v1/pronunciation/free-assess`, {
          method: 'POST',
          body: fd,
        });
        const elapsed = Math.round(performance.now() - t0);
        setLatencyMs(elapsed);

        const minWait = Math.max(0, 750 - (performance.now() - t0));
        if (minWait > 0) {
          await new Promise((r) => window.setTimeout(r, minWait));
        }

        const data = await res.json();
        if (res.ok && data.detected_transcript) {
          setLiveSttFinalList([data.detected_transcript]);
          setLiveSttInterim('');
          if (typeof data.stt_confidence === 'number') {
            setLiveSttConfidence(data.stt_confidence);
          }
          setReferenceText(data.detected_transcript);
          setAssessResult({
            overall_score: data.overall_score,
            metrics: data.metrics,
            words: data.words,
            connected_speech: data.connected_speech || computeClientConnectedSpeech(data.words),
          });
          setShowResultPopup(true);
        } else {
          const fallbackText = [...liveSttFinalList, liveSttInterim].join(' ').trim();
          if (fallbackText) {
            setReferenceText(fallbackText);
            await submitAudioForAssessment(wavBlob, 'free_speech_16k.wav');
          } else {
            setErrorMsg(data?.detail || 'No clear speech detected. Please speak slightly louder.');
          }
        }
      } catch (err: any) {
        setErrorMsg(`Free-speech scoring error: ${err?.message || 'Unable to score audio'}`);
      } finally {
        setIsAnalyzing(false);
      }
    }
  };

  // --- Submit Audio to Mode B Pronunciation Engine ---
  const submitAudioForAssessment = async (blob: Blob, filename: string) => {
    const cleanRef = referenceText.trim();
    if (!cleanRef) return;

    setIsAnalyzing(true);
    setErrorMsg(null);
    if (avatarRuntimeRef.current) {
      avatarRuntimeRef.current.setActivity('thinking');
      avatarRuntimeRef.current.setExpression('surprised', 0.45);
      if (typeof avatarRuntimeRef.current.setGaze === 'function') {
        avatarRuntimeRef.current.setGaze('up');
      }
      avatarRuntimeRef.current.setHeadTurn(0.08);
    }
    setCoachBubble('🤔 Hmm, let me listen closely to your sounds, syllable stress, and flow...');

    const t0 = performance.now();
    try {
      const fd = new FormData();
      fd.append('audio', blob, filename);
      fd.append('reference_text', cleanRef);
      fd.append('language', selectedLang === 'all' ? 'en' : selectedLang);
      if (activeLibraryItem) {
        fd.append('sentence_id', String(activeLibraryItem.id));
      }

      const res = await fetch(`${apiBase}/api/v1/pronunciation/assess`, {
        method: 'POST',
        body: fd,
      });
      const elapsed = Math.round(performance.now() - t0);
      setLatencyMs(elapsed);

      // Keep the thinking avatar screen visible for at least 750ms so the transition feels natural
      const minWait = Math.max(0, 750 - (performance.now() - t0));
      if (minWait > 0) {
        await new Promise((resolve) => window.setTimeout(resolve, minWait));
      }

      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.detail || 'Could not score recording. Please try speaking slightly louder.');
        return;
      }

      // Enrich with client-side fallbacks if needed
      const enrichedWords: WordItem[] = (data.words || []).map((w: WordItem) => {
        const phonemes = (w.phonemes || []).map((p) => {
          if (typeof p === 'string') return p;
          if (p.error && !p.articulatory_diff) {
            return {
              ...p,
              articulatory_diff: computeClientArticulatoryDiff(p.expected, p.heard),
            };
          }
          return p;
        });
        const word_stress =
          w.word_stress ||
          computeClientWordStress(w.expected_ipa, phonemes as any, w.start_ms, w.end_ms);
        return { ...w, phonemes, word_stress };
      });

      const connected_speech =
        data.connected_speech || computeClientConnectedSpeech(enrichedWords as any);

      const finalResult: AssessResponse = {
        ...data,
        words: enrichedWords,
        connected_speech,
      };

      setAssessResult(finalResult);
      if (activeTab === 'practice') {
        setJourneyStep('review');
        setShowSoundDetails(false);
        setShowResultPopup(false);
      } else {
        setShowResultPopup(true);
      }

      // Update local library item best_score & attempts_count
      const score = finalResult.overall_score;
      const updatedItems = libraryItems.map((item) => {
        if (
          item.id === activeItemId ||
          item.text.toLowerCase() === cleanRef.toLowerCase()
        ) {
          return {
            ...item,
            best_score: Math.max(item.best_score || 0, score),
            attempts_count: (item.attempts_count || 0) + 1,
            last_practiced_at: new Date().toISOString(),
          };
        }
        return item;
      });
      setLibraryItems(updatedItems);
      saveFallbackLibrary(updatedItems);

      // Refresh server stats if available
      fetch(`${apiBase}/api/v1/library/stats`)
        .then((r) => (r.ok ? r.json() : null))
        .then((st) => {
          if (st) setLibraryStats(st);
        })
        .catch(() => {});

      // Gamification rewards
      const stars = score >= 90 ? 3 : score >= 75 ? 2 : score >= 55 ? 1 : 0;
      const nextStreak = score >= 80 ? streak + 1 : 0;
      const gainedXp = 15 + stars * 10;
      setStreak(nextStreak);
      setXp((prev) => {
        const v = prev + gainedXp;
        localStorage.setItem('gts_xp', String(v));
        return v;
      });
      localStorage.setItem('gts_streak', String(nextStreak));

      if (stars >= 2) {
        if (soundEffectsOn) playVictoryChime(stars === 3);
        if (stars === 3) launchConfetti();
      } else if (score >= 60) {
        if (soundEffectsOn) playVictoryChime(false);
      } else {
        triggerTone(320, 0.14);
      }

      if (score >= 60) {
        const rt = avatarRuntimeRef.current;
        if (rt) {
          rt.setActivity('idle');
          rt.setExpression('happy', stars >= 2 ? 1.0 : 0.75);
          const gestures: string[] =
            rt.getCapabilities?.()?.gestures || Object.keys(rt.getAnimations?.() || {});
          if (gestures.includes('celebrate')) {
            void rt.playGesture('celebrate');
          } else if (gestures.includes('nod')) {
            void rt.playGesture('nod');
          }
          if (typeof rt.setGaze === 'function') {
            rt.setGaze(isMobileView ? 'down' : 'forward', isMobileView ? 0.55 : 1);
          }
          setAvatarViseme('smile');
        }
        setCoachBubble(
          stars >= 2
            ? `🎉 Wonderful job! You scored <strong>${score}%</strong>! Open word & sound details to explore more.`
            : `🎉 Nice work — you scored <strong>${score}%</strong>! Open word & sound details to polish the tricky spots.`
        );
      } else {
        if (avatarRuntimeRef.current) {
          avatarRuntimeRef.current.setActivity('idle');
          avatarRuntimeRef.current.setExpression('concerned', 0.85);
          if (typeof avatarRuntimeRef.current.setGaze === 'function') {
            avatarRuntimeRef.current.setGaze(isMobileView ? 'down' : 'forward', isMobileView ? 0.55 : 1);
          }
        }
        setCoachBubble(
          `💡 You scored <strong>${score}%</strong>. Check my top tip and tap <strong>Try Again</strong> whenever you're ready!`
        );
      }

      // Select lowest scoring word automatically for helpful coaching
      if (enrichedWords.length > 0) {
        let minIdx = 0;
        for (let i = 1; i < enrichedWords.length; i++) {
          if ((enrichedWords[i].score ?? 100) < (enrichedWords[minIdx].score ?? 100)) {
            minIdx = i;
          }
        }
        setSelectedWordIdx(minIdx);
      }
    } catch (err: any) {
      setErrorMsg(`Connection error: ${err?.message || 'Unable to reach pronunciation server'}`);
    } finally {
      setIsAnalyzing(false);
    }
  };

  // --- Computed Display Helpers ---
  const displayWords: WordItem[] = assessResult?.words || previewWords;
  const currentInspectWord: WordItem | undefined =
    displayWords[selectedWordIdx] || displayWords[0];

  const masteredCount = useMemo(
    () => libraryItems.filter((i) => i.best_score >= 85).length,
    [libraryItems]
  );
  const practicedCount = useMemo(
    () => libraryItems.filter((i) => i.attempts_count > 0).length,
    [libraryItems]
  );

  const starsForScore = (score: number) =>
    score >= 90 ? 3 : score >= 75 ? 2 : score >= 55 ? 1 : 0;

  return (
    <>
      {/* =====================================================================
          1. COMPACT STICKY TOP APP BAR & ZERO-OVERFLOW TAB RIBBON
         ===================================================================== */}
      <header
        className="tv-sticky-appbar"
        style={{
          background: isDark ? 'rgba(15, 23, 42, 0.92)' : 'rgba(255, 255, 255, 0.94)',
        }}
      >
        <div className="tv-appbar-inner">
          {/* Compact Brand + Always-Accessible Language Selector */}
          <div className="tv-brand-compact">
            <IconTile tone="navy" size={34} depth={3}>
              <Mic size={17} />
            </IconTile>
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontWeight: 900,
                  fontSize: 16,
                  letterSpacing: '-0.02em',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <span>TransitVox</span>
                <span
                  title={serverOnline ? 'Connected to Speech Engine' : 'Connecting...'}
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: 99,
                    backgroundColor: serverOnline ? '#16A34A' : '#F59E0B',
                    display: 'inline-block',
                  }}
                />
              </div>
              <select
                value={selectedLang === 'all' ? 'de' : selectedLang}
                onChange={(e) => {
                  const newLang = e.target.value;
                  setSelectedLang(newLang);
                  const firstForLang = libraryItems.find((i) => i.language === newLang);
                  if (firstForLang) selectLibraryItemForPractice(firstForLang);
                }}
                title="Choose your language"
                style={{
                  marginTop: 1,
                  padding: '1px 4px',
                  borderRadius: 6,
                  border: `1px solid ${c.border}`,
                  background: c.surface,
                  color: c.text,
                  fontSize: 11,
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {LANGUAGE_OPTIONS.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.flag} {l.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Zero-Overflow 4-Tab Segmented Ribbon */}
          <nav
            className="tv-tab-ribbon"
            style={{
              background: isDark ? '#1E293B' : '#EEF2F6',
              border: `1px solid ${c.border}`,
            }}
          >
            <button
              type="button"
              className="tv-tab-btn"
              onClick={() => setActiveTab('practice')}
              style={{
                background:
                  activeTab === 'practice' ? (isDark ? '#2F5FC4' : '#0D3B84') : 'transparent',
                color: activeTab === 'practice' ? '#FFFFFF' : c.text,
              }}
            >
              <Target size={13} style={{ flexShrink: 0 }} />
              <span>Practice</span>
            </button>
            <button
              type="button"
              className="tv-tab-btn"
              onClick={() => setActiveTab('livestt')}
              style={{
                background:
                  activeTab === 'livestt' ? (isDark ? '#2F5FC4' : '#0D3B84') : 'transparent',
                color: activeTab === 'livestt' ? '#FFFFFF' : c.text,
              }}
            >
              <Mic size={13} style={{ flexShrink: 0 }} />
              <span>Free talk</span>
            </button>
            <button
              type="button"
              className="tv-tab-btn"
              onClick={() => setActiveTab('library')}
              style={{
                background:
                  activeTab === 'library' ? (isDark ? '#2F5FC4' : '#0D3B84') : 'transparent',
                color: activeTab === 'library' ? '#FFFFFF' : c.text,
              }}
            >
              <BookOpen size={13} style={{ flexShrink: 0 }} />
              <span>Phrases</span>
            </button>
            <button
              type="button"
              className="tv-tab-btn"
              onClick={() => setActiveTab('progress')}
              style={{
                background:
                  activeTab === 'progress' ? (isDark ? '#2F5FC4' : '#0D3B84') : 'transparent',
                color: activeTab === 'progress' ? '#FFFFFF' : c.text,
              }}
            >
              <TrendingUp size={13} style={{ flexShrink: 0 }} />
              <span>Progress</span>
            </button>
          </nav>

          {/* Compact Right HUD: Streak + Settings */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <Pill tone="orange">
              <Flame size={12} /> {streak}
            </Pill>
            <button
              type="button"
              onClick={() => setShowSettingsModal(true)}
              title="Settings"
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                border: `1.5px solid ${c.border}`,
                background: c.surface,
                color: c.text,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <Settings size={16} />
            </button>
          </div>
        </div>
      </header>

      <div className="tv-app-shell">
        {/* =====================================================================
            TAB 1: PRACTICE STUDIO (USER-CENTRIC PRONUNCIATION WORKSPACE)
           ===================================================================== */}
        {activeTab === 'practice' && (
          <PracticeJourney
            isDark={isDark}
            c={c}
            journeyStep={journeyStep}
            setJourneyStep={setJourneyStep}
            hideWords={hideWords}
            setHideWords={setHideWords}
            showSoundDetails={showSoundDetails}
            setShowSoundDetails={setShowSoundDetails}
            hasListened={hasListened}
            tourIndex={tourIndex}
            onAdvanceTour={handleAdvanceTour}
            onSkipTour={finishTour}
            onStartTour={handleStartTour}
            characterId={characterId}
            setCharacterId={setCharacterId}
            characters={CHARACTERS}
            mouthViseme={mouthViseme}
            coachBubble={coachBubble}
            avatarHostRef={avatarHostRef}
            isAnalyzing={isAnalyzing}
            isRecording={isRecording}
            isPlayingMyVoice={isPlayingMyVoice}
            recordedAudioUrl={recordedAudioUrl}
            liveMicLevel={liveMicLevel}
            countdownValue={countdownValue}
            autoStopVad={autoStopVad}
            selectedLang={selectedLang}
            onSelectLanguage={(newLang) => {
              setSelectedLang(newLang);
              const first = libraryItems.find((i) => i.language === newLang);
              if (first) {
                setActiveItemId(first.id);
                setReferenceText(first.text);
                setAssessResult(null);
                setHasListened(false);
              }
            }}
            filterType={filterType}
            setFilterType={setFilterType}
            filterDifficulty={filterDifficulty}
            setFilterDifficulty={setFilterDifficulty}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            filteredItems={filteredItems}
            activeItemId={activeItemId}
            activeLibraryItem={activeLibraryItem}
            referenceText={referenceText}
            onChangeCustomText={(txt) => {
              setReferenceText(txt);
              setAssessResult(null);
              setHasListened(false);
            }}
            speechSpeed={speechSpeed}
            setSpeechSpeed={setSpeechSpeed}
            displayWords={displayWords}
            currentInspectWord={currentInspectWord}
            selectedWordIdx={selectedWordIdx}
            setSelectedWordIdx={setSelectedWordIdx}
            speakingWordIdx={speakingWordIdx}
            assessResult={assessResult}
            errorMsg={errorMsg}
            selectLibraryItemForPractice={selectLibraryItemForPractice}
            stepDeckItem={stepDeckItem}
            openCreateModal={openCreateModal}
            speakCoachPhrase={speakCoachPhrase}
            startRecording={startRecording}
            stopRecordingAndScore={stopRecordingAndScore}
            startGuidedPractice={startGuidedPractice}
            playMyVoice={playMyVoice}
            playSelectedWordSlice={playSelectedWordSlice}
            handleFileUpload={handleFileUpload}
            animateWordVisemes={animateWordVisemes}
            setAvatarViseme={setAvatarViseme}
            friendlyVisemeLabel={friendlyVisemeLabel}
            starsForScore={starsForScore}
            intonationLabels={INTONATION_LABELS}
          />
        )}

      {/* =====================================================================
          TAB 1B: LIVE STT & FREE-SPEECH PRONUNCIATION COACH (faster-whisper-small)
         ===================================================================== */}
      {activeTab === 'livestt' && (
        <GameCard innerStyle={{ padding: '18px 20px' }} style={{ position: 'relative' }}>
          {isAnalyzing && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                zIndex: 35,
                borderRadius: 20,
                background: isDark ? 'rgba(15, 23, 42, 0.92)' : 'rgba(255, 255, 255, 0.94)',
                backdropFilter: 'blur(6px)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 24,
                textAlign: 'center',
                gap: 12,
              }}
            >
              <div
                style={{
                  width: 68,
                  height: 68,
                  borderRadius: 999,
                  background: 'rgba(248, 154, 28, 0.16)',
                  border: '3px solid #F89A1C',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 32,
                }}
              >
                🤔
              </div>
              <div style={{ fontSize: 19, fontWeight: 900 }}>
                Transcribing and scoring your free speech...
              </div>
              <div style={{ fontSize: 13, color: c.muted, maxWidth: 380 }}>
                Listening in{' '}
                {LANGUAGE_OPTIONS.find((l) => l.code === selectedLang)?.label || 'German'} and scoring
                every sound and word stress
              </div>
            </div>
          )}

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 10,
              marginBottom: 14,
            }}
          >
            <div>
              <div style={{ fontSize: 19, fontWeight: 900 }}>
                🎙️ Free talk
              </div>
              <div style={{ fontSize: 12.5, color: c.muted }}>
                Speak freely in your chosen language. Your words appear as you talk, and you can score your pronunciation.
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {isLiveSttStreaming && (
                <Pill tone={vadVoiceActive ? 'green' : isPass2Verifying ? 'orange' : 'slate'}>
                  {vadVoiceActive
                    ? '🟢 Hearing your words'
                    : isPass2Verifying
                    ? '🧠 Double-checking...'
                    : '⚪ Waiting for your voice'}
                </Pill>
              )}
              <Pill tone={modeAReady ? 'green' : 'orange'}>
                {modeAReady ? `🟢 ${modeAProvider}` : '⚡ Getting ready'}
              </Pill>
              <select
                value={selectedLang === 'all' ? 'auto' : selectedLang}
                onChange={(e) => setSelectedLang(e.target.value)}
                style={{
                  padding: '7px 11px',
                  borderRadius: 10,
                  border: `1.5px solid ${c.border}`,
                  background: c.surface,
                  color: c.text,
                  fontWeight: 800,
                  fontSize: 13,
                  cursor: 'pointer',
                }}
              >
                <option value="auto">🌐 Auto-Detect (Nemotron 3.5)</option>
                {LANGUAGE_OPTIONS.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.flag} {l.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Listening method (engine choice) lives under Advanced so learners are not asked to pick an engine. */}
          <button
            type="button"
            onClick={() => setShowEngineChoice((v) => !v)}
            aria-expanded={showEngineChoice}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              width: '100%',
              marginBottom: 8,
              padding: '8px 12px',
              borderRadius: 12,
              border: `1px solid ${c.border}`,
              background: c.surface,
              color: c.muted,
              fontFamily: 'inherit',
              fontSize: 12,
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            <span>
              Advanced: how should we listen?{' '}
              <strong style={{ color: c.text }}>
                {sttEngineMode === 'hybrid'
                  ? 'Both'
                  : sttEngineMode === 'whisper_only'
                  ? 'Our server'
                  : 'This browser'}
              </strong>
            </span>
            <span aria-hidden="true">{showEngineChoice ? '▲' : '▼'}</span>
          </button>
          {showEngineChoice && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 8,
              marginBottom: 12,
              padding: '8px 12px',
              borderRadius: 12,
              background: c.surface,
              border: `1px solid ${c.border}`,
            }}
          >
            <span style={{ fontSize: 12, fontWeight: 800, color: c.muted }}>
              How should we listen?
            </span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {(
                [
                  { id: 'hybrid', label: '🔄 Both' },
                  { id: 'whisper_only', label: '🧠 Our server' },
                  { id: 'browser_only', label: '⚡ This browser' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSttEngineMode(m.id)}
                  style={{
                    padding: '5px 10px',
                    borderRadius: 999,
                    border: `1.5px solid ${sttEngineMode === m.id ? '#0D3B84' : c.border}`,
                    background:
                      sttEngineMode === m.id ? (isDark ? '#2F5FC4' : '#0D3B84') : 'transparent',
                    color: sttEngineMode === m.id ? '#FFFFFF' : c.text,
                    fontSize: 11.5,
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
          )}

          {/* Live Transcript Display Box */}
          <div
            style={{
              minHeight: 135,
              padding: '16px 18px',
              borderRadius: 16,
              background: isDark ? '#0F172A' : '#F8FAFC',
              border: `2px solid ${isLiveSttStreaming ? '#F89A1C' : c.border}`,
              marginBottom: 14,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <div style={{ fontSize: 18, fontWeight: 800, lineHeight: 1.5, color: c.text }}>
              {liveSttFinalList.length === 0 && !liveSttInterim ? (
                <span style={{ color: c.muted, fontWeight: 600, fontSize: 15 }}>
                  {isLiveSttStreaming
                    ? `👂 Listening in ${
                        LANGUAGE_OPTIONS.find((l) => l.code === selectedLang)?.label || 'German'
                      }... Speak any sentence!`
                    : 'Tap "Record a clip" or "Live words" below and speak in your selected language...'}
                </span>
              ) : (
                <>
                  <span>{liveSttFinalList.join(' ')} </span>
                  {liveSttInterim && (
                    <span style={{ color: '#F89A1C', fontStyle: 'italic' }}>
                      {liveSttInterim} ...
                    </span>
                  )}
                </>
              )}
            </div>

            {/* Side-by-Side Pass 1 vs Pass 2 Comparison Box when both produced results */}
            {(lastWhisperText || lastBrowserText) && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                  gap: 8,
                  paddingTop: 8,
                  borderTop: `1px dashed ${c.border}`,
                  fontSize: 12,
                }}
              >
                {lastWhisperText && (
                  <div
                    onClick={() => {
                      pass1CommittedRef.current = [lastWhisperText];
                      setLiveSttFinalList([lastWhisperText]);
                      setLastSttSource('🧠 Using our server');
                    }}
                    title="Tap to use this version"
                    style={{
                      padding: '6px 10px',
                      borderRadius: 8,
                      background: isDark ? 'rgba(56,189,248,0.1)' : '#EFF6FF',
                      border: '1px solid rgba(56,189,248,0.35)',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ fontWeight: 900, fontSize: 11, color: '#0284C7' }}>
                      🧠 Heard by our server {latencyMs ? `(${latencyMs}ms)` : ''}:
                    </div>
                    <div style={{ fontWeight: 700, marginTop: 2 }}>{lastWhisperText}</div>
                  </div>
                )}
                {lastBrowserText && (
                  <div
                    onClick={() => {
                      pass1CommittedRef.current = [lastBrowserText];
                      setLiveSttFinalList([lastBrowserText]);
                      setLastSttSource('⚡ Using your browser');
                    }}
                    title="Tap to use this version"
                    style={{
                      padding: '6px 10px',
                      borderRadius: 8,
                      background: isDark ? 'rgba(34,197,94,0.1)' : '#F0FDF4',
                      border: '1px solid rgba(34,197,94,0.35)',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ fontWeight: 900, fontSize: 11, color: '#16A34A' }}>
                      ⚡ Heard by your browser (first pass):
                    </div>
                    <div style={{ fontWeight: 700, marginTop: 2 }}>{lastBrowserText}</div>
                  </div>
                )}
              </div>
            )}

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 8,
                fontSize: 11.5,
                color: c.muted,
              }}
            >
              <span>
                Language:{' '}
                <strong>
                  {LANGUAGE_OPTIONS.find((l) => l.code === selectedLang)?.flag || '🇩🇪'}{' '}
                  {LANGUAGE_OPTIONS.find((l) => l.code === selectedLang)?.label || 'German'}
                </strong>
                {lastSttSource && (
                  <>
                    {' '}
                    · <strong style={{ color: '#0D3B84' }}>{lastSttSource}</strong>
                  </>
                )}
                {liveSttConfidence !== null && (
                  <> · Confidence: <strong>{Math.round(liveSttConfidence * 100)}%</strong></>
                )}
              </span>
              {(liveSttFinalList.length > 0 || liveSttInterim || lastWhisperText || lastBrowserText) && (
                <button
                  type="button"
                  onClick={() => {
                    pass1CommittedRef.current = [];
                    pass1InterimRef.current = '';
                    setLiveSttFinalList([]);
                    setLiveSttInterim('');
                    setLiveSttConfidence(null);
                    setLastWhisperText('');
                    setLastBrowserText('');
                    setLastSttSource('');
                  }}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: '#DC2626',
                    fontWeight: 800,
                    fontSize: 11.5,
                    cursor: 'pointer',
                  }}
                >
                  Clear transcript
                </button>
              )}
            </div>
          </div>

          {(isLiveSttStreaming || isSttRecordingClip) && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '8px 12px',
                borderRadius: 12,
                background: 'rgba(248,154,28,0.12)',
                border: '1px solid rgba(248,154,28,0.4)',
                marginBottom: 12,
              }}
            >
              <span style={{ fontSize: 12, fontWeight: 800, color: '#F89A1C' }}>
                {isSttRecordingClip ? '🔴 Recording a clip...' : '🔴 Live words...'}
              </span>
              <div
                style={{
                  flex: 1,
                  height: 8,
                  borderRadius: 99,
                  background: isDark ? '#1E293B' : '#E2E8F0',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${liveMicLevel}%`,
                    height: '100%',
                    background: 'linear-gradient(90deg, #22C55E, #F89A1C)',
                    transition: 'width 0.06s linear',
                  }}
                />
              </div>
            </div>
          )}

          {errorMsg && (
            <div
              style={{
                padding: '8px 12px',
                borderRadius: 10,
                background: 'rgba(220,38,38,0.12)',
                color: '#DC2626',
                fontSize: 13,
                fontWeight: 700,
                marginBottom: 12,
              }}
            >
              ⚠️ {errorMsg}
            </div>
          )}

          <div className="tv-action-bar">
            {!isLiveSttStreaming && !isSttRecordingClip && (
              <>
                <div className="tv-speak-main-btn" style={{ display: 'flex' }}>
                  <ChunkyButton
                    tone="orange"
                    fullWidth
                    onClick={startSttClipRecording}
                    disabled={isAnalyzing}
                  >
                    <Mic size={17} /> Record a clip
                  </ChunkyButton>
                </div>

                <ChunkyButton
                  tone="navy"
                  onClick={startLiveSttStream}
                  disabled={isAnalyzing}
                >
                  <Sparkles size={16} /> Live words
                </ChunkyButton>
              </>
            )}

            {isSttRecordingClip && (
              <>
                <div className="tv-speak-main-btn" style={{ display: 'flex' }}>
                  <ChunkyButton
                    tone="navy"
                    fullWidth
                    onClick={() => stopSttClipRecording(false)}
                  >
                    <Square size={16} /> Stop and show words
                  </ChunkyButton>
                </div>
                <ChunkyButton
                  tone="green"
                  onClick={() => stopSttClipRecording(true)}
                >
                  <CheckCircle2 size={16} /> Stop and score
                </ChunkyButton>
              </>
            )}

            {isLiveSttStreaming && (
              <>
                <div className="tv-speak-main-btn" style={{ display: 'flex' }}>
                  <ChunkyButton
                    tone="green"
                    fullWidth
                    onClick={() => stopLiveSttStream(true)}
                  >
                    <CheckCircle2 size={17} /> Stop and score
                  </ChunkyButton>
                </div>
                <ChunkyButton tone="red" onClick={() => stopLiveSttStream(false)}>
                  <Square size={16} /> Stop
                </ChunkyButton>
              </>
            )}

            {/* Upload Audio to Transcribe Only */}
            {!isLiveSttStreaming && !isSttRecordingClip && (
              <label style={{ cursor: 'pointer' }} title="Upload WAV, MP3, M4A, or WebM to Transcribe">
                <input
                  type="file"
                  accept="audio/*"
                  onChange={(e) => handleSttFileUpload(e, false)}
                  disabled={isAnalyzing}
                  style={{ display: 'none' }}
                />
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    height: 46,
                    padding: '0 16px',
                    borderRadius: 14,
                    border: `2px solid ${c.border}`,
                    background: c.face,
                    color: c.text,
                    fontSize: 13,
                    fontWeight: 900,
                  }}
                >
                  <Upload size={15} /> Upload a recording
                </span>
              </label>
            )}

            {/* Upload Audio to Transcribe & Score Pronunciation */}
            {!isLiveSttStreaming && !isSttRecordingClip && (
              <label
                style={{ cursor: 'pointer' }}
                title="Upload audio to transcribe with Whisper AND score pronunciation"
              >
                <input
                  type="file"
                  accept="audio/*"
                  onChange={(e) => handleSttFileUpload(e, true)}
                  disabled={isAnalyzing}
                  style={{ display: 'none' }}
                />
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    height: 46,
                    padding: '0 16px',
                    borderRadius: 14,
                    border: '2px solid #0D3B84',
                    background: isDark ? '#2F5FC4' : '#0D3B84',
                    color: '#FFFFFF',
                    fontSize: 13,
                    fontWeight: 900,
                  }}
                >
                  <Sparkles size={15} /> Upload and score
                </span>
              </label>
            )}

            {recordedAudioUrl && !isLiveSttStreaming && !isSttRecordingClip && (
              <ChunkyButton
                tone="green"
                onClick={playMyVoice}
                disabled={isPlayingMyVoice}
              >
                <Play size={15} /> {isPlayingMyVoice ? 'Playing...' : 'Play Audio'}
              </ChunkyButton>
            )}

            {(liveSttFinalList.length > 0 || liveSttInterim) &&
              !isLiveSttStreaming &&
              !isSttRecordingClip && (
                <ChunkyButton
                  tone="soft"
                  onClick={() => {
                    const text = [...liveSttFinalList, liveSttInterim].join(' ').trim();
                    if (text) {
                      setReferenceText(text);
                      setActiveTab('practice');
                    }
                  }}
                >
                  <Target size={15} /> Practice this sentence
                </ChunkyButton>
              )}
          </div>
        </GameCard>
      )}

      {/* =====================================================================
          TAB 2: WORD & PHRASE BANK (SQLITE DATABASE MANAGER)
         ===================================================================== */}
      {activeTab === 'library' && (
        <GameCard style={{ padding: '18px 20px' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 12,
              marginBottom: 16,
            }}
          >
            <div>
              <div style={{ fontSize: 20, fontWeight: 900 }}>
                📚 Phrases
              </div>
              <div style={{ fontSize: 13, color: c.muted }}>
                Browse, search, or add your own words and sentences. The app works out the sounds and syllable stress for you.
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <ChunkyButton tone="navy" size="sm" onClick={() => openCreateModal('word')}>
                <Plus size={15} /> Add single word
              </ChunkyButton>
              <ChunkyButton tone="orange" size="sm" onClick={() => openCreateModal('phrase')}>
                <Plus size={15} /> Add phrase or sentence
              </ChunkyButton>
            </div>
          </div>

          {/* Search & Filters Row */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 10,
              marginBottom: 16,
              alignItems: 'center',
            }}
          >
            <div style={{ position: 'relative', flex: '1 1 240px' }}>
              <Search
                size={15}
                color={c.muted}
                style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)' }}
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search words, phrases, categories, or sounds (e.g. /θ/, interview)..."
                style={{
                  width: '100%',
                  padding: '8px 12px 8px 34px',
                  borderRadius: 10,
                  border: `1.5px solid ${c.border}`,
                  background: c.surface,
                  color: c.text,
                  fontSize: 13,
                }}
              />
            </div>

            <select
              value={selectedLang}
              onChange={(e) => setSelectedLang(e.target.value)}
              style={{
                padding: '8px 10px',
                borderRadius: 10,
                border: `1.5px solid ${c.border}`,
                background: c.surface,
                color: c.text,
                fontWeight: 700,
                fontSize: 13,
              }}
            >
              <option value="all">🌐 All Languages</option>
              {LANGUAGE_OPTIONS.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.flag} {l.label}
                </option>
              ))}
            </select>

            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value as any)}
              style={{
                padding: '8px 10px',
                borderRadius: 10,
                border: `1.5px solid ${c.border}`,
                background: c.surface,
                color: c.text,
                fontWeight: 700,
                fontSize: 13,
              }}
            >
              <option value="all">All types</option>
              <option value="word">🔤 Single words</option>
              <option value="phrase">💬 Phrases</option>
            </select>

            <select
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              style={{
                padding: '8px 10px',
                borderRadius: 10,
                border: `1.5px solid ${c.border}`,
                background: c.surface,
                color: c.text,
                fontWeight: 700,
                fontSize: 13,
              }}
            >
              <option value="all">All Categories</option>
              {CATEGORY_OPTIONS.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          {/* Items Grid */}
          <div className="tv-library-grid">
            {filteredItems.map((item) => {
              const langMeta = LANGUAGE_OPTIONS.find((l) => l.code === item.language);
              return (
                <div
                  key={item.id}
                  style={{
                    padding: '14px 16px',
                    borderRadius: 14,
                    border: `1.5px solid ${c.border}`,
                    background: c.surface,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 10,
                  }}
                >
                  <div>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: 6,
                      }}
                    >
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                        <Pill tone={item.item_type === 'word' ? 'purple' : 'blue'}>
                          {item.item_type === 'word' ? '🔤 Word' : '💬 Phrase'}
                        </Pill>
                        <Pill tone="gray">
                          {langMeta?.flag || '🌐'} {item.difficulty}
                        </Pill>
                        {item.focus_phoneme && (
                          <Pill tone="orange">{item.focus_phoneme}</Pill>
                        )}
                      </div>

                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          title="Edit"
                          style={{
                            border: 'none',
                            background: 'transparent',
                            color: c.muted,
                            cursor: 'pointer',
                            padding: 4,
                          }}
                        >
                          <Edit3 size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteLibraryItem(item.id)}
                          title="Delete"
                          style={{
                            border: 'none',
                            background: 'transparent',
                            color: '#DC2626',
                            cursor: 'pointer',
                            padding: 4,
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    <div style={{ fontSize: 17, fontWeight: 900, marginBottom: 3 }}>
                      {item.text}
                    </div>
                    {item.expected_ipa && (
                      <div
                        style={{
                          fontSize: 12,
                          fontFamily: 'monospace',
                          color: '#0D3B84',
                          marginBottom: 6,
                        }}
                      >
                        /{item.expected_ipa}/
                      </div>
                    )}
                    {item.meaning_or_tip && (
                      <div style={{ fontSize: 12, color: c.muted, lineHeight: 1.4 }}>
                        💡 {item.meaning_or_tip}
                      </div>
                    )}
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      paddingTop: 8,
                      borderTop: `1px solid ${c.border}`,
                    }}
                  >
                    <div style={{ fontSize: 12, color: c.muted }}>
                      {item.attempts_count > 0 ? (
                        <span>
                          Best: <strong style={{ color: '#16A34A' }}>{item.best_score}%</strong> ·{' '}
                          {item.attempts_count} tries
                        </span>
                      ) : (
                        <span>Not practiced yet</span>
                      )}
                    </div>
                    <ChunkyButton
                      tone="navy"
                      size="sm"
                      onClick={() => selectLibraryItemForPractice(item)}
                    >
                      <Target size={14} /> Practice
                    </ChunkyButton>
                  </div>
                </div>
              );
            })}
          </div>
        </GameCard>
      )}

      {/* =====================================================================
          TAB 3: MY PROGRESS & WEAK SOUNDS COACH
         ===================================================================== */}
      {activeTab === 'progress' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="tv-progress-stats-grid">
            <StatTile
              label="Mastered (85%+)"
              value={`${libraryStats?.mastered_count ?? masteredCount} / ${libraryItems.length}`}
              tone="green"
            />
            <StatTile
              label="Phrases practiced"
              value={`${libraryStats?.practiced_count ?? practicedCount}`}
              tone="blue"
            />
            <StatTile
              label="Average score"
              value={libraryStats?.average_score ? `${libraryStats.average_score}%` : 'No attempts yet'}
              tone="navy"
            />
            <StatTile label="XP" value={`${xp} XP`} tone="orange" />
          </div>

          {/* Sounds to Focus On */}
          <GameCard style={{ padding: '18px 20px' }}>
            <div style={{ fontSize: 18, fontWeight: 900, marginBottom: 4 }}>
              🎯 Sound guide
            </div>
            <div style={{ fontSize: 13, color: c.muted, marginBottom: 14 }}>
              Tap a sound to practice words that train that exact mouth placement.
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
                gap: 12,
              }}
            >
              {Object.entries(FRIENDLY_PHONEME_GUIDES).map(([sym, info]) => (
                <div
                  key={sym}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 14,
                    border: `1.5px solid ${c.border}`,
                    background: c.surface,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <div>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: 4,
                      }}
                    >
                      <span style={{ fontSize: 18, fontWeight: 900, fontFamily: 'monospace' }}>
                        /{sym}/ · {info.name}
                      </span>
                      <Pill tone="purple">{info.mouthShape}</Pill>
                    </div>
                    <div style={{ fontSize: 12, fontWeight: 700, color: '#F89A1C', marginBottom: 4 }}>
                      Examples: {info.example}
                    </div>
                    <div style={{ fontSize: 12, color: c.muted, lineHeight: 1.4 }}>
                      {info.howTo}
                    </div>
                  </div>
                  <ChunkyButton
                    tone="soft"
                    size="sm"
                    onClick={() => {
                      const match = libraryItems.find(
                        (it) =>
                          it.focus_phoneme.includes(sym) ||
                          it.expected_ipa.includes(sym)
                      );
                      if (match) selectLibraryItemForPractice(match);
                      else setActiveTab('practice');
                    }}
                  >
                    <Target size={13} /> Practice /{sym}/ Words
                  </ChunkyButton>
                </div>
              ))}
            </div>
          </GameCard>
        </div>
      )}

      {/* =====================================================================
          MODAL 1: RESULT POPUP MODAL AFTER SPEAKING
         ===================================================================== */}
      {showResultPopup && assessResult && (
        <div
          className="tv-modal-backdrop"
          onClick={() => setShowResultPopup(false)}
        >
          <div
            className="tv-modal-scroll-box"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 500 }}
          >
            <GameCard innerStyle={{ padding: '18px 20px', textAlign: 'center' }}>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  onClick={() => setShowResultPopup(false)}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: c.muted,
                    cursor: 'pointer',
                  }}
                >
                  <X size={20} />
                </button>
              </div>

              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 8 }}>
                <StarRow earned={starsForScore(assessResult.overall_score)} total={3} size={28} />
              </div>

              <div style={{ fontSize: 20, fontWeight: 900, marginBottom: 4 }}>
                {assessResult.overall_score >= 90
                  ? '🌟 Outstanding Pronunciation!'
                  : assessResult.overall_score >= 75
                  ? '👏 Great Job — Very Clear!'
                  : '💪 Good Effort — Let’s Polish It!'}
              </div>
              <div style={{ fontSize: 13, color: c.muted, marginBottom: 14 }}>
                “{referenceText}”
              </div>

              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 16 }}>
                <ProgressRing
                  value={assessResult.overall_score}
                  size={108}
                  stroke={10}
                  tone={
                    assessResult.overall_score >= 85
                      ? 'green'
                      : assessResult.overall_score >= 65
                      ? 'orange'
                      : 'red'
                  }
                  label={`${assessResult.overall_score}%`}
                  sublabel="Overall"
                />
              </div>

              <div className="tv-popup-stats-grid">
                <StatTile
                  label="Sounds"
                  value={`${assessResult.metrics.accuracy}%`}
                  tone="green"
                />
                <StatTile
                  label="Smoothness"
                  value={`${assessResult.metrics.fluency}%`}
                  tone="blue"
                />
                <StatTile
                  label="Rhythm"
                  value={`${assessResult.metrics.prosody_similarity}%`}
                  tone="purple"
                />
              </div>

              {/* Short Analysis Box inside Popup */}
              {(() => {
                const words = assessResult.words || [];
                let topSoundIssue: {
                  word: string;
                  expected: string;
                  heard: string;
                  tip: string;
                  guideName?: string;
                } | null = null;
                for (const w of words) {
                  for (const p of w.phonemes || []) {
                    if (typeof p !== 'string' && p.error && p.expected) {
                      const guide = FRIENDLY_PHONEME_GUIDES[p.expected];
                      topSoundIssue = {
                        word: w.word,
                        expected: p.expected,
                        heard: p.heard || '∅',
                        guideName: guide?.name,
                        tip:
                          p.articulatory_diff ||
                          guide?.howTo ||
                          `Focus on the /${p.expected}/ sound in "${w.word}".`,
                      };
                      break;
                    }
                  }
                  if (topSoundIssue) break;
                }

                const stressShiftWord = words.find(
                  (w) =>
                    w.word_stress &&
                    w.word_stress.syllable_count > 1 &&
                    !w.word_stress.stress_correct
                );

                return (
                  <div
                    style={{
                      textAlign: 'left',
                      padding: '12px 14px',
                      borderRadius: 14,
                      background: isDark ? '#1E293B' : '#F8FAFC',
                      border: `1.5px solid ${c.border}`,
                      marginBottom: 16,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: 6,
                      }}
                    >
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 900,
                          textTransform: 'uppercase',
                          letterSpacing: 0.4,
                          color: '#0D3B84',
                        }}
                      >
                        📋 Quick summary
                      </span>
                      <span style={{ fontSize: 10.5, color: c.muted, fontWeight: 700 }}>
                        {isPlayingMyVoice
                          ? '🔊 Playing your voice...'
                          : '👆 Tap any word to hear your recording'}
                      </span>
                    </div>

                    {/* Interactive Word-by-Word Playback Strip with Live Speaking Animation */}
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: 7,
                        alignItems: 'center',
                        padding: '6px 0 2px',
                      }}
                    >
                      {words.map((w, idx) => {
                        const ok = w.status === 'correct';
                        const warn = w.status === 'warning';
                        const isWordPlaying = speakingWordIdx === idx;
                        const bg = isWordPlaying
                          ? '#F89A1C'
                          : ok
                          ? 'rgba(22,163,74,0.14)'
                          : warn
                          ? 'rgba(217,119,6,0.15)'
                          : 'rgba(220,38,38,0.15)';
                        const fg = isWordPlaying
                          ? '#1F1300'
                          : ok
                          ? '#16A34A'
                          : warn
                          ? '#D97706'
                          : '#DC2626';
                        return (
                          <button
                            key={idx}
                            type="button"
                            className={isWordPlaying ? 'tv-speaking-word-Active' : undefined}
                            onClick={() => playSelectedWordSlice(w, idx)}
                            title={`Tap to hear your recording of "${w.word}"`}
                            style={{
                              padding: '5px 11px',
                              borderRadius: 999,
                              border: isWordPlaying
                                ? '2px solid #B86E0B'
                                : `1.5px solid ${fg}44`,
                              background: bg,
                              color: fg,
                              fontWeight: 900,
                              fontSize: 12.5,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              transition: 'all 0.15s ease',
                            }}
                          >
                            {isWordPlaying && (
                              <span className="tv-eq-bars">
                                <span />
                                <span />
                                <span />
                              </span>
                            )}
                            <span>{w.word}</span>
                            {typeof w.score === 'number' && (
                              <span style={{ opacity: 0.85, fontSize: 11 }}>{w.score}%</span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {/* Top Sound Takeaway */}
                    <div style={{ fontSize: 12, lineHeight: 1.45, color: c.text }}>
                      {topSoundIssue ? (
                        <>
                          👄 <strong>Sound fix ({topSoundIssue.word}):</strong>{' '}
                          {topSoundIssue.guideName ? `${topSoundIssue.guideName}. ` : ''}You said{' '}
                          <code>/{topSoundIssue.heard}/</code> instead of{' '}
                          <code>/{topSoundIssue.expected}/</code> — {topSoundIssue.tip}
                        </>
                      ) : (
                        <>
                          ✅ <strong>Sounds:</strong> Every target sound matched clearly!
                        </>
                      )}
                    </div>

                    {/* Stress or Connected Speech Takeaway */}
                    {stressShiftWord && stressShiftWord.word_stress ? (
                      <div style={{ fontSize: 12, lineHeight: 1.45, color: c.text }}>
                        🎵 <strong>Word Stress ({stressShiftWord.word}):</strong>{' '}
                        {stressShiftWord.word_stress.coaching_tip ||
                          stressShiftWord.word_stress.tip ||
                          'Make the stressed syllable slightly longer and louder.'}
                      </div>
                    ) : assessResult.connected_speech?.summary_tip ? (
                      <div style={{ fontSize: 12, lineHeight: 1.45, color: c.text }}>
                        🌊 <strong>Flow:</strong> {assessResult.connected_speech.summary_tip}
                      </div>
                    ) : null}
                  </div>
                );
              })()}

              <div className="tv-popup-actions">
                {recordedAudioUrl && (
                  <ChunkyButton tone="green" size="sm" onClick={playMyVoice}>
                    <Play size={15} /> Hear My Voice
                  </ChunkyButton>
                )}
                <ChunkyButton
                  tone="orange"
                  size="sm"
                  onClick={() => {
                    setShowResultPopup(false);
                    startRecording();
                  }}
                >
                  <Mic size={15} /> Try Again
                </ChunkyButton>
                <ChunkyButton
                  tone="soft"
                  size="sm"
                  onClick={() => setShowResultPopup(false)}
                >
                  <CheckCircle2 size={15} /> See details
                </ChunkyButton>
                <ChunkyButton
                  tone="navy"
                  size="sm"
                  onClick={() => {
                    setShowResultPopup(false);
                    stepDeckItem(1);
                  }}
                >
                  Next <ChevronRight size={15} />
                </ChunkyButton>
              </div>
            </GameCard>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 2: ADD / EDIT WORD OR PHRASE IN DATABASE
         ===================================================================== */}
      {showItemModal && (
        <div
          className="tv-modal-backdrop"
          onClick={() => setShowItemModal(false)}
        >
          <div
            className="tv-modal-scroll-box"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 520 }}
          >
            <GameCard innerStyle={{ padding: '18px 20px' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 14,
                }}
              >
                <div style={{ fontSize: 18, fontWeight: 900 }}>
                  {editingItem ? '✏️ Edit word or phrase' : '➕ Add word or phrase'}
                </div>
                <button
                  type="button"
                  onClick={() => setShowItemModal(false)}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: c.muted,
                    cursor: 'pointer',
                  }}
                >
                  <X size={20} />
                </button>
              </div>

              <form onSubmit={handleSaveLibraryItem} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div>
                  <label style={{ fontSize: 12, fontWeight: 800, display: 'block', marginBottom: 4 }}>
                    Word or phrase text *
                  </label>
                  <input
                    type="text"
                    required
                    value={formText}
                    onChange={(e) => setFormText(e.target.value)}
                    placeholder="e.g. Collaboration or Could you repeat that please"
                    style={{
                      width: '100%',
                      padding: '9px 12px',
                      borderRadius: 10,
                      border: `1.5px solid ${c.border}`,
                      background: c.surface,
                      color: c.text,
                      fontSize: 14,
                      fontWeight: 700,
                    }}
                  />
                </div>

                <div className="tv-form-two-col">
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 800, display: 'block', marginBottom: 4 }}>
                      Language
                    </label>
                    <select
                      value={formLang}
                      onChange={(e) => setFormLang(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: 10,
                        border: `1.5px solid ${c.border}`,
                        background: c.surface,
                        color: c.text,
                        fontWeight: 700,
                      }}
                    >
                      {LANGUAGE_OPTIONS.map((l) => (
                        <option key={l.code} value={l.code}>
                          {l.flag} {l.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={{ fontSize: 12, fontWeight: 800, display: 'block', marginBottom: 4 }}>
                      Difficulty
                    </label>
                    <select
                      value={formDifficulty}
                      onChange={(e) => setFormDifficulty(e.target.value as any)}
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: 10,
                        border: `1.5px solid ${c.border}`,
                        background: c.surface,
                        color: c.text,
                        fontWeight: 700,
                      }}
                    >
                      <option value="Beginner">🌱 Beginner</option>
                      <option value="Intermediate">⚡ Intermediate</option>
                      <option value="Advanced">🔥 Advanced</option>
                    </select>
                  </div>
                </div>

                <div className="tv-form-two-col">
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 800, display: 'block', marginBottom: 4 }}>
                      Category
                    </label>
                    <select
                      value={formCategory}
                      onChange={(e) => setFormCategory(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: 10,
                        border: `1.5px solid ${c.border}`,
                        background: c.surface,
                        color: c.text,
                        fontWeight: 700,
                      }}
                    >
                      {CATEGORY_OPTIONS.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={{ fontSize: 12, fontWeight: 800, display: 'block', marginBottom: 4 }}>
                      Focus Sound (Optional)
                    </label>
                    <input
                      type="text"
                      value={formFocusPhoneme}
                      onChange={(e) => setFormFocusPhoneme(e.target.value)}
                      placeholder="e.g. /θ/ or Word Stress"
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: 10,
                        border: `1.5px solid ${c.border}`,
                        background: c.surface,
                        color: c.text,
                        fontSize: 13,
                      }}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ fontSize: 12, fontWeight: 800, display: 'block', marginBottom: 4 }}>
                    Coaching Tip or Meaning (Optional)
                  </label>
                  <input
                    type="text"
                    value={formTip}
                    onChange={(e) => setFormTip(e.target.value)}
                    placeholder="e.g. Stress the second syllable and link smoothly"
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: 10,
                      border: `1.5px solid ${c.border}`,
                      background: c.surface,
                      color: c.text,
                      fontSize: 13,
                    }}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
                  <ChunkyButton
                    tone="soft"
                    type="button"
                    onClick={() => setShowItemModal(false)}
                  >
                    Cancel
                  </ChunkyButton>
                  <ChunkyButton tone="navy" type="submit" disabled={savingItem}>
                    {savingItem ? 'Saving...' : 'Save phrase'}
                  </ChunkyButton>
                </div>
              </form>
            </GameCard>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 3: SETTINGS & CONNECTION PREFERENCES
         ===================================================================== */}
      {showSettingsModal && (
        <div
          className="tv-modal-backdrop"
          onClick={() => setShowSettingsModal(false)}
        >
          <div
            className="tv-modal-scroll-box"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 440 }}
          >
            <GameCard innerStyle={{ padding: '18px 20px' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 14,
                }}
              >
                <div style={{ fontSize: 18, fontWeight: 900 }}>⚙️ Settings</div>
                <button
                  type="button"
                  onClick={() => setShowSettingsModal(false)}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: c.muted,
                    cursor: 'pointer',
                  }}
                >
                  <X size={20} />
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: 14 }}>Light or dark</div>
                    <div style={{ fontSize: 12, color: c.muted }}>Switch the look of the app</div>
                  </div>
                  <ChunkyButton tone="soft" size="sm" onClick={toggleTheme}>
                    {isDark ? <Sun size={15} /> : <Moon size={15} />}{' '}
                    {isDark ? 'Light Mode' : 'Dark Mode'}
                  </ChunkyButton>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: 14 }}>Score when I stop speaking</div>
                    <div style={{ fontSize: 12, color: c.muted }}>
                      Scores your recording about 1 second after you stop
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={autoStopVad}
                    onChange={(e) => setAutoStopVad(e.target.checked)}
                    style={{ width: 18, height: 18, cursor: 'pointer' }}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: 14 }}>Sounds and chimes</div>
                    <div style={{ fontSize: 12, color: c.muted }}>
                      Gentle chimes on start, stop and star rewards
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={soundEffectsOn}
                    onChange={(e) => setSoundEffectsOn(e.target.checked)}
                    style={{ width: 18, height: 18, cursor: 'pointer' }}
                  />
                </div>

                <div
                  style={{
                    paddingTop: 12,
                    borderTop: `1px solid ${c.border}`,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 800, fontSize: 14 }}>Advanced: connection</div>
                    <div style={{ fontSize: 11, color: c.muted }}>
                      {serverOnline ? '🟢 Connected' : '🟠 Offline'} ·{' '}
                      {usingServerDb ? 'Saved on the server' : 'Saved on this device'}
                      {latencyMs ? ` · Last response: ${latencyMs}ms` : ''}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <ChunkyButton
                      tone={apiTarget === 'aws' ? 'navy' : 'soft'}
                      size="sm"
                      onClick={() => setApiTarget('aws')}
                    >
                      ☁️ Cloud
                    </ChunkyButton>
                    <ChunkyButton
                      tone={apiTarget === 'local' ? 'navy' : 'soft'}
                      size="sm"
                      onClick={() => setApiTarget('local')}
                    >
                      💻 This computer
                    </ChunkyButton>
                  </div>
                </div>
              </div>
            </GameCard>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 4: MOBILE PRACTICE FILTER POPUP
         ===================================================================== */}
      {/* =====================================================================
          MODAL: MORE PRACTICE OPTIONS (PHONES)
         ===================================================================== */}
      {showMoreModal && (
        <div className="tv-modal-backdrop" onClick={() => setShowMoreModal(false)}>
          <div
            className="tv-modal-scroll-box"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 420 }}
          >
            <GameCard innerStyle={{ padding: '18px 20px' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 14,
                }}
              >
                <div style={{ fontSize: 18, fontWeight: 900 }}>More options</div>
                <button
                  type="button"
                  onClick={() => setShowMoreModal(false)}
                  aria-label="Close"
                  style={{ border: 'none', background: 'transparent', color: c.muted, cursor: 'pointer' }}
                >
                  <X size={20} />
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div>
                  <div style={{ fontWeight: 800, fontSize: 14, marginBottom: 6 }}>Coach voice speed</div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <ChunkyButton
                      tone={speechSpeed === 1.0 ? 'navy' : 'soft'}
                      size="sm"
                      onClick={() => setSpeechSpeed(1.0)}
                    >
                      Normal
                    </ChunkyButton>
                    <ChunkyButton
                      tone={speechSpeed < 1 ? 'navy' : 'soft'}
                      size="sm"
                      onClick={() => setSpeechSpeed(0.75)}
                    >
                      Slow
                    </ChunkyButton>
                  </div>
                </div>

                <div>
                  <div style={{ fontWeight: 800, fontSize: 14, marginBottom: 6 }}>Your coach</div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {CHARACTERS.map((ch) => (
                      <ChunkyButton
                        key={ch.id}
                        tone={characterId === ch.id ? 'navy' : 'soft'}
                        size="sm"
                        onClick={() => setCharacterId(ch.id)}
                      >
                        {ch.label}
                      </ChunkyButton>
                    ))}
                  </div>
                </div>

                <div
                  style={{
                    paddingTop: 12,
                    borderTop: `1px solid ${c.border}`,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <ChunkyButton
                    tone="navy"
                    fullWidth
                    disabled={isRecording || isAnalyzing}
                    onClick={() => {
                      setShowMoreModal(false);
                      startGuidedPractice();
                    }}
                  >
                    <Sparkles size={16} /> Count me in (3-2-1)
                  </ChunkyButton>

                  <label style={{ cursor: 'pointer', display: 'block' }} title="Upload a WAV file">
                    <input
                      type="file"
                      accept="audio/wav,audio/*"
                      onChange={(e) => {
                        setShowMoreModal(false);
                        handleFileUpload(e);
                      }}
                      style={{ display: 'none' }}
                    />
                    <span
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 6,
                        height: 46,
                        borderRadius: 14,
                        border: `2px solid ${c.border}`,
                        background: c.face,
                        color: c.text,
                        fontSize: 13,
                        fontWeight: 900,
                      }}
                    >
                      <Upload size={15} /> Upload a recording
                    </span>
                  </label>

                  <ChunkyButton
                    tone="green"
                    fullWidth
                    disabled={!recordedAudioUrl || isRecording || isPlayingMyVoice}
                    onClick={playMyVoice}
                  >
                    <Play size={16} />{' '}
                    {isPlayingMyVoice
                      ? 'Playing...'
                      : recordedAudioUrl
                      ? 'Hear My Voice'
                      : 'Hear My Voice (after you record)'}
                  </ChunkyButton>
                </div>
              </div>
            </GameCard>
          </div>
        </div>
      )}

      {showFilterModal && (
        <div
          className="tv-modal-backdrop"
          onClick={() => setShowFilterModal(false)}
        >
          <div
            className="tv-modal-scroll-box"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 420 }}
          >
            <GameCard innerStyle={{ padding: '18px 20px' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 14,
                }}
              >
                <div style={{ fontSize: 18, fontWeight: 900, display: 'flex', alignItems: 'center', gap: 8 }}>
                  <SlidersHorizontal size={18} color="#0D3B84" /> Choose phrase
                </div>
                <button
                  type="button"
                  onClick={() => setShowFilterModal(false)}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: c.muted,
                    cursor: 'pointer',
                  }}
                >
                  <X size={20} />
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {/* Language */}
                <div>
                  <label style={{ fontSize: 12, fontWeight: 800, display: 'block', marginBottom: 6 }}>
                    Language
                  </label>
                  <select
                    value={selectedLang}
                    onChange={(e) => {
                      const newLang = e.target.value;
                      setSelectedLang(newLang);
                      const firstForLang = libraryItems.find((i) => i.language === newLang);
                      if (firstForLang) selectLibraryItemForPractice(firstForLang);
                    }}
                    style={{
                      width: '100%',
                      padding: '9px 12px',
                      borderRadius: 10,
                      border: `1.5px solid ${c.border}`,
                      background: c.surface,
                      color: c.text,
                      fontWeight: 800,
                      fontSize: 13.5,
                    }}
                  >
                    {LANGUAGE_OPTIONS.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.flag} {l.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Practice Mode (Words vs Phrases) */}
                <div>
                  <label style={{ fontSize: 12, fontWeight: 800, display: 'block', marginBottom: 6 }}>
                    Practice Mode
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                    {(['all', 'word', 'phrase'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setFilterType(t)}
                        style={{
                          padding: '8px 6px',
                          borderRadius: 10,
                          border: `1.5px solid ${filterType === t ? '#0D3B84' : c.border}`,
                          background:
                            filterType === t ? (isDark ? '#2F5FC4' : '#0D3B84') : c.surface,
                          color: filterType === t ? '#FFFFFF' : c.text,
                          fontWeight: 800,
                          fontSize: 12,
                          cursor: 'pointer',
                        }}
                      >
                        {t === 'all' ? 'All' : t === 'word' ? '🔤 Words' : '💬 Phrases'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Difficulty Level */}
                <div>
                  <label style={{ fontSize: 12, fontWeight: 800, display: 'block', marginBottom: 6 }}>
                    Difficulty Level
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                    {(['all', 'Beginner', 'Intermediate', 'Advanced'] as const).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setFilterDifficulty(d)}
                        style={{
                          padding: '8px 10px',
                          borderRadius: 10,
                          border: `1.5px solid ${filterDifficulty === d ? '#F89A1C' : c.border}`,
                          background:
                            filterDifficulty === d ? 'rgba(248,154,28,0.18)' : c.surface,
                          color: filterDifficulty === d ? '#F89A1C' : c.text,
                          fontWeight: 800,
                          fontSize: 12,
                          cursor: 'pointer',
                        }}
                      >
                        {d === 'all' ? 'All Levels' : d}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Category */}
                <div>
                  <label style={{ fontSize: 12, fontWeight: 800, display: 'block', marginBottom: 6 }}>
                    Topic Category
                  </label>
                  <select
                    value={filterCategory}
                    onChange={(e) => setFilterCategory(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '9px 12px',
                      borderRadius: 10,
                      border: `1.5px solid ${c.border}`,
                      background: c.surface,
                      color: c.text,
                      fontWeight: 700,
                      fontSize: 13,
                    }}
                  >
                    <option value="all">All Categories</option>
                    {CATEGORY_OPTIONS.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Phrase list: on phones the deck strip is hidden, so the choice is made here. */}
                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: 6,
                    }}
                  >
                    <label style={{ fontSize: 12, fontWeight: 800 }}>
                      {filteredItems.length} phrases
                    </label>
                    <ChunkyButton
                      tone="soft"
                      size="sm"
                      onClick={() => {
                        setShowFilterModal(false);
                        openCreateModal(filterType === 'word' ? 'word' : 'phrase');
                      }}
                    >
                      <Plus size={14} /> Add word or phrase
                    </ChunkyButton>
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                      maxHeight: 280,
                      overflowY: 'auto',
                    }}
                  >
                    {filteredItems.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          selectLibraryItemForPractice(item);
                          setShowFilterModal(false);
                        }}
                        style={{
                          textAlign: 'left',
                          padding: '10px 12px',
                          borderRadius: 12,
                          border: `2px solid ${item.id === activeItemId ? '#F89A1C' : c.border}`,
                          background:
                            item.id === activeItemId
                              ? isDark
                                ? 'rgba(248,154,28,0.14)'
                                : '#FFFBEB'
                              : c.surface,
                          color: c.text,
                          cursor: 'pointer',
                          fontFamily: 'inherit',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            marginBottom: 3,
                          }}
                        >
                          <span style={{ fontSize: 11, fontWeight: 800, color: c.muted }}>
                            {item.item_type === 'word' ? 'Word' : 'Phrase'} · {item.difficulty}
                          </span>
                          <StarRow earned={starsForScore(item.best_score || 0)} total={3} size={12} />
                        </div>
                        <div style={{ fontWeight: 800, fontSize: 14 }}>{item.text}</div>
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            fontSize: 11,
                            color: c.muted,
                            marginTop: 2,
                          }}
                        >
                          <span>{item.focus_phoneme || item.category}</span>
                          {item.best_score > 0 ? (
                            <strong style={{ color: '#16A34A' }}>Best: {item.best_score}%</strong>
                          ) : (
                            <span>Not practiced yet</span>
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                <ChunkyButton
                  tone="navy"
                  fullWidth
                  onClick={() => setShowFilterModal(false)}
                >
                  Show {filteredItems.length} phrases
                </ChunkyButton>
              </div>
            </GameCard>
          </div>
        </div>
      )}
      </div>
    </>
  );
}
