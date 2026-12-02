import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eye,
  EyeOff,
  HelpCircle,
  Mic,
  Play,
  Plus,
  Search,
  Sparkles,
  Square,
  Upload,
  Volume2,
} from 'lucide-react';
import { ChunkyButton, GameCard, Pill, ProgressRing, StarRow } from './game-ui';
import { FRIENDLY_PHONEME_GUIDES, LANGUAGE_OPTIONS, type LibraryItem } from './library-data';
import { ipaToViseme } from '../../app/static/visemes.mjs';

export type JourneyStep = 'coach' | 'choose' | 'listen' | 'speak' | 'review';

export interface CharacterOption {
  id: string;
  label: string;
  emoji: string;
  tagline?: string;
}

export interface TourBeat {
  step: JourneyStep;
  title: string;
  message: (coachLabel: string) => string;
}

export const COACH_TOUR_BEATS: TourBeat[] = [
  {
    step: 'coach',
    title: 'Step 1 of 5 · Select your coach',
    message: (coach) =>
      `Hi! I'm <strong>${coach}</strong>. Pick any coach you want to practice with, then tap <strong>Continue</strong>!`,
  },
  {
    step: 'choose',
    title: 'Step 2 of 5 · Pick a phrase',
    message: () =>
      `Next, pick a word or phrase you'd like to practice — or type your own.`,
  },
  {
    step: 'listen',
    title: 'Step 3 of 5 · Listen & watch',
    message: () =>
      `Tap <strong>Listen</strong> to hear me say it and watch my mouth shape. Toggle <strong>Hide words</strong> anytime for an ear challenge!`,
  },
  {
    step: 'speak',
    title: 'Step 4 of 5 · Your turn',
    message: () =>
      `When you're ready, tap <strong>Tap to Speak</strong> and say it naturally. I'll listen and check every sound.`,
  },
  {
    step: 'review',
    title: 'Step 5 of 5 · Clear feedback',
    message: () =>
      `After you speak, I'll share your score and one clear tip — with deeper sound guides tucked away until you want them.`,
  },
];

interface PracticeJourneyProps {
  isDark: boolean;
  c: {
    face: string;
    card: string;
    border: string;
    shelf: string;
    text: string;
    muted: string;
    surface: string;
  };
  journeyStep: JourneyStep;
  setJourneyStep: (step: JourneyStep) => void;
  hideWords: boolean;
  setHideWords: React.Dispatch<React.SetStateAction<boolean>>;
  showSoundDetails: boolean;
  setShowSoundDetails: React.Dispatch<React.SetStateAction<boolean>>;
  hasListened: boolean;
  tourIndex: number | null;
  onAdvanceTour: () => void;
  onSkipTour: () => void;
  onStartTour: () => void;
  characterId: string;
  setCharacterId: (id: string) => void;
  characters: CharacterOption[];
  mouthViseme: string;
  coachBubble: string;
  avatarHostRef: React.RefObject<HTMLDivElement | null>;
  isAnalyzing: boolean;
  isRecording: boolean;
  isPlayingMyVoice: boolean;
  recordedAudioUrl: string | null;
  liveMicLevel: number;
  countdownValue: number | null;
  autoStopVad: boolean;
  selectedLang: string;
  onSelectLanguage: (lang: string) => void;
  filterType: 'all' | 'word' | 'phrase';
  setFilterType: (t: 'all' | 'word' | 'phrase') => void;
  filterDifficulty: string;
  setFilterDifficulty: (d: string) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  filteredItems: LibraryItem[];
  activeItemId: number;
  activeLibraryItem: LibraryItem | null;
  referenceText: string;
  onChangeCustomText: (txt: string) => void;
  speechSpeed: number;
  setSpeechSpeed: React.Dispatch<React.SetStateAction<number>>;
  displayWords: any[];
  currentInspectWord: any;
  selectedWordIdx: number;
  setSelectedWordIdx: (idx: number) => void;
  speakingWordIdx: number | null;
  assessResult: any;
  errorMsg: string | null;
  selectLibraryItemForPractice: (item: LibraryItem) => void;
  stepDeckItem: (delta: number) => void;
  openCreateModal: (defaultType?: 'word' | 'phrase') => void;
  speakCoachPhrase: (customText?: string, onFinish?: () => void) => void;
  startRecording: () => void;
  stopRecordingAndScore: () => void;
  startGuidedPractice: () => void;
  playMyVoice: () => void;
  playSelectedWordSlice: (wordObj: any, idx: number) => void;
  handleFileUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  animateWordVisemes: (wordObj: any, durationMs?: number) => void;
  setAvatarViseme: (viseme: string) => void;
  friendlyVisemeLabel: (viseme: string) => string;
  starsForScore: (score: number) => number;
  intonationLabels: Record<string, string>;
}

const STEP_META: Array<{ id: JourneyStep; num: number; label: string; sub: string }> = [
  { id: 'coach', num: 1, label: 'Coach', sub: 'Pick buddy' },
  { id: 'choose', num: 2, label: 'Choose', sub: 'Pick phrase' },
  { id: 'listen', num: 3, label: 'Listen', sub: 'Hear coach' },
  { id: 'speak', num: 4, label: 'Speak', sub: 'Your turn' },
  { id: 'review', num: 5, label: 'Review', sub: 'Feedback' },
];

export function PracticeJourney(props: PracticeJourneyProps) {
  const {
    isDark,
    c,
    journeyStep,
    setJourneyStep,
    hideWords,
    setHideWords,
    showSoundDetails,
    setShowSoundDetails,
    hasListened,
    tourIndex,
    onAdvanceTour,
    onSkipTour,
    onStartTour,
    characterId,
    setCharacterId,
    characters,
    mouthViseme,
    coachBubble,
    avatarHostRef,
    isAnalyzing,
    isRecording,
    isPlayingMyVoice,
    recordedAudioUrl,
    liveMicLevel,
    countdownValue,
    autoStopVad,
    selectedLang,
    onSelectLanguage,
    filterType,
    setFilterType,
    filterDifficulty,
    setFilterDifficulty,
    searchQuery,
    setSearchQuery,
    filteredItems,
    activeItemId,
    activeLibraryItem,
    referenceText,
    onChangeCustomText,
    speechSpeed,
    setSpeechSpeed,
    displayWords,
    currentInspectWord,
    selectedWordIdx,
    setSelectedWordIdx,
    speakingWordIdx,
    assessResult,
    errorMsg,
    selectLibraryItemForPractice,
    stepDeckItem,
    openCreateModal,
    speakCoachPhrase,
    startRecording,
    stopRecordingAndScore,
    startGuidedPractice,
    playMyVoice,
    playSelectedWordSlice,
    handleFileUpload,
    animateWordVisemes,
    setAvatarViseme,
    friendlyVisemeLabel,
    starsForScore,
    intonationLabels,
  } = props;

  const activeCoach = characters.find((ch) => ch.id === characterId) || characters[0];
  const tourBeat = tourIndex !== null ? COACH_TOUR_BEATS[tourIndex] : null;
  const activeStepIdx = STEP_META.findIndex((s) => s.id === journeyStep);

  const canStepDone = (id: JourneyStep) => {
    if (id === 'coach') return activeStepIdx > 0;
    if (id === 'choose') return Boolean(referenceText.trim()) && activeStepIdx > 1;
    if (id === 'listen') return hasListened && activeStepIdx > 2;
    if (id === 'speak') return Boolean(assessResult) && activeStepIdx > 3;
    return Boolean(assessResult) && journeyStep === 'review';
  };

  // Top single takeaway for Step 4 Review
  const reviewTopTip = React.useMemo(() => {
    if (!assessResult) return null;
    for (const w of assessResult.words || []) {
      for (const p of w.phonemes || []) {
        if (typeof p !== 'string' && p.error) {
          const g = p.expected ? FRIENDLY_PHONEME_GUIDES[p.expected] : null;
          return {
            title: `Focus on “${w.word}”`,
            detail: p.articulatory_diff || g?.howTo || `Try shaping /${p.expected}/ a little more clearly.`,
          };
        }
      }
    }
    if (assessResult.connected_speech?.summary_tip) {
      return {
        title: 'Smoothness & Flow',
        detail: assessResult.connected_speech.summary_tip,
      };
    }
    return {
      title: 'Great clarity!',
      detail: 'Your sounds matched clearly. Try the next phrase or aim for 100%!',
    };
  }, [assessResult]);

  return (
    <>
      {/* 1. User Journey Progress Stepper */}
      <div className="tv-journey-bar" role="tablist" aria-label="Practice journey">
        {STEP_META.map((s) => {
          const isCurrent = journeyStep === s.id;
          const isDone = canStepDone(s.id);
          const isDisabled = s.id === 'review' && !assessResult;
          return (
            <button
              key={s.id}
              type="button"
              disabled={isDisabled}
              onClick={() => setJourneyStep(s.id)}
              className="tv-journey-step-btn"
              style={{
                border: `2px solid ${
                  isCurrent ? '#F89A1C' : isDone ? 'rgba(22, 163, 74, 0.45)' : c.border
                }`,
                background: isCurrent
                  ? isDark
                    ? 'rgba(248, 154, 28, 0.16)'
                    : '#FFFBEB'
                  : c.card,
                color: isDisabled ? c.muted : c.text,
                opacity: isDisabled ? 0.55 : 1,
                cursor: isDisabled ? 'not-allowed' : 'pointer',
                boxShadow: isCurrent ? '0 4px 14px rgba(248, 154, 28, 0.16)' : 'none',
              }}
            >
              <span
                className="tv-journey-num"
                style={{
                  background: isCurrent
                    ? '#F89A1C'
                    : isDone
                    ? '#16A34A'
                    : isDark
                    ? '#1E293B'
                    : '#EEF2F6',
                  color: isCurrent ? '#1F1300' : isDone ? '#FFFFFF' : c.muted,
                }}
              >
                {isDone && !isCurrent ? <Check size={13} strokeWidth={3} /> : s.num}
              </span>
              <span style={{ minWidth: 0 }}>
                <span style={{ display: 'block', lineHeight: 1.15 }}>{s.label}</span>
                <span
                  className="tv-journey-sub"
                  style={{ display: 'block', fontSize: 11, fontWeight: 600, color: c.muted }}
                >
                  {s.sub}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {/* 2. Main Split Workspace: Modern Character Stage (Left) + Single Focused Step (Right) */}
      <div className="gts-stage-grid">
        {/* Countdown Overlay */}
        {countdownValue !== null && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 40,
              borderRadius: 20,
              background: 'rgba(15, 23, 42, 0.85)',
              backdropFilter: 'blur(6px)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#FFFFFF',
            }}
          >
            <div style={{ fontSize: 84, fontWeight: 900, color: '#F89A1C' }}>{countdownValue}</div>
            <div style={{ fontSize: 16, fontWeight: 800 }}>
              Take a breath and get ready to speak...
            </div>
          </div>
        )}

        {/* Left Column: Character Guide with Studio Lighting & Ground Shadow */}
        <GameCard innerStyle={{ padding: 14 }}>
          <div className="tv-avatar-layout">
            {/* Compact Character Switcher & Walkthrough Replay */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <select
                value={characterId}
                onChange={(e) => setCharacterId(e.target.value)}
                aria-label="Choose your coach"
                style={{
                  flex: 1,
                  minWidth: 0,
                  padding: '6px 10px',
                  borderRadius: 10,
                  border: `1.5px solid ${c.border}`,
                  background: c.surface,
                  color: c.text,
                  fontWeight: 800,
                  fontSize: 12.5,
                  cursor: 'pointer',
                }}
              >
                {characters.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.emoji} {ch.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={onStartTour}
                title="Let your coach guide you through the app"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '6px 10px',
                  borderRadius: 10,
                  border: `1.5px solid ${tourBeat ? '#F89A1C' : c.border}`,
                  background: tourBeat ? 'rgba(248, 154, 28, 0.16)' : c.surface,
                  color: tourBeat ? '#F89A1C' : c.text,
                  fontWeight: 800,
                  fontSize: 12,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                <HelpCircle size={14} /> Guide
              </button>
            </div>

            {/* Studio Stage + Grounded Character Shadows */}
            <div
              className={`tv-avatar-stage ${isDark ? 'tv-avatar-stage--dark' : ''} ${
                isRecording || isAnalyzing || speakingWordIdx !== null ? 'tv-avatar-stage--active' : ''
              }`}
              style={{
                background: isDark
                  ? 'radial-gradient(circle at 50% 34%, #26354d 0%, #162032 62%, #0f172a 100%)'
                  : 'radial-gradient(circle at 50% 34%, #FFFFFF 0%, #EFF6FF 58%, #DBEAFE 100%)',
                border: `1.5px solid ${isAnalyzing || isRecording ? '#F89A1C' : c.border}`,
                boxShadow: isDark
                  ? 'inset 0 1px 0 rgba(255,255,255,0.06), 0 10px 24px rgba(0,0,0,0.28)'
                  : 'inset 0 2px 12px rgba(255,255,255,0.85), 0 10px 24px rgba(13,59,132,0.08)',
              }}
            >
              {/* Soft elliptical contact shadows under the character */}
              <div className="tv-avatar-floor-shadow" />
              <div className="tv-avatar-floor-shadow-core" />

              {/* Pixi Canvas Host */}
              <div ref={avatarHostRef} className="tv-avatar-viewport" />

              {/* Subtle active mouth-shape chip only when articulating */}
              {mouthViseme !== 'neutral' && (
                <div style={{ position: 'absolute', bottom: 10, right: 10, zIndex: 4 }}>
                  <Pill tone="purple">{friendlyVisemeLabel(mouthViseme)}</Pill>
                </div>
              )}
            </div>

            {/* Coach Guidance / Interactive Walkthrough Speech Bubble */}
            <div
              className="tv-coach-bubble"
              style={{
                background: tourBeat
                  ? isDark
                    ? 'rgba(248, 154, 28, 0.14)'
                    : '#FFFBEB'
                  : isDark
                  ? '#1E293B'
                  : '#F8FAFC',
                border: `1.5px solid ${tourBeat ? '#F89A1C' : c.border}`,
                color: c.text,
              }}
            >
              {tourBeat ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ fontSize: 11, fontWeight: 900, color: '#F89A1C', letterSpacing: '0.02em' }}>
                    {tourBeat.title}
                  </div>
                  <div
                    dangerouslySetInnerHTML={{
                      __html: tourBeat.message(activeCoach?.label || 'your coach'),
                    }}
                  />
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 2 }}>
                    <button
                      type="button"
                      onClick={onSkipTour}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: c.muted,
                        fontSize: 12,
                        fontWeight: 700,
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    >
                      Skip tour
                    </button>
                    <ChunkyButton tone="orange" size="sm" onClick={onAdvanceTour}>
                      {tourIndex === COACH_TOUR_BEATS.length - 1 ? "Let's start!" : 'Next tip'}
                      <ArrowRight size={14} />
                    </ChunkyButton>
                  </div>
                </div>
              ) : (
                <div dangerouslySetInnerHTML={{ __html: coachBubble }} />
              )}
            </div>
          </div>
        </GameCard>

        {/* Right Column: Strictly ONE Journey Step at a Time */}
        <GameCard
          style={{
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
          }}
          innerStyle={{
            padding: '20px 22px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: 16,
            height: '100%',
          }}
        >
          {/* Analyzing Overlay */}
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
                  boxShadow: '0 0 24px rgba(248, 154, 28, 0.35)',
                }}
              >
                {activeCoach?.emoji || '🤔'}
              </div>
              <div style={{ fontSize: 20, fontWeight: 900 }}>
                {activeCoach?.label || 'Coach'} is listening back...
              </div>
              <div style={{ fontSize: 13, color: c.muted, maxWidth: 360 }}>
                Scoring your sounds, rhythm, and clarity.
              </div>
            </div>
          )}

          {/* ===============================================================
              STEP 1: SELECT YOUR COACH — Carousel Selector
             =============================================================== */}
          {journeyStep === 'coach' && (() => {
            const curIdx = Math.max(0, characters.findIndex((ch) => ch.id === characterId));
            const prevCoach = characters[(curIdx - 1 + characters.length) % characters.length];
            const nextCoach = characters[(curIdx + 1) % characters.length];
            const stepCoach = (delta: number) => {
              const next = characters[(curIdx + delta + characters.length) % characters.length];
              if (next) setCharacterId(next.id);
            };
            return (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                  <div>
                    <div style={{ fontSize: 11, fontWeight: 900, textTransform: 'uppercase', color: '#F89A1C', letterSpacing: '0.04em' }}>
                      Step 1 · Select your coach
                    </div>
                    <h2 style={{ margin: '2px 0 4px', fontSize: 22, fontWeight: 900 }}>
                      Who would you like to practice with?
                    </h2>
                    <p style={{ margin: 0, fontSize: 13.5, color: c.muted }}>
                      Swipe or browse through the coaches to preview them live on stage.
                    </p>
                  </div>
                  <Pill tone="navy">
                    {curIdx + 1} / {characters.length}
                  </Pill>
                </div>

                {/* Carousel Row: Prev Arrow + Peeking Cards + Next Arrow */}
                <div
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowLeft') stepCoach(-1);
                    if (e.key === 'ArrowRight') stepCoach(1);
                  }}
                  style={{ outline: 'none', display: 'flex', flexDirection: 'column', gap: 14, margin: 'auto 0' }}
                >
                  <div className="tv-carousel-row">
                    <button
                      type="button"
                      className="tv-carousel-arrow"
                      aria-label="Previous coach"
                      onClick={() => stepCoach(-1)}
                      style={{
                        border: `1.5px solid ${c.border}`,
                        background: c.surface,
                        color: c.text,
                        boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
                      }}
                    >
                      <ChevronLeft size={20} />
                    </button>

                    <div className="tv-carousel-stage">
                      {/* Previous Coach Peek */}
                      {prevCoach && (
                        <button
                          type="button"
                          className="tv-carousel-peek"
                          onClick={() => setCharacterId(prevCoach.id)}
                          style={{
                            borderRadius: 16,
                            padding: '14px 10px',
                            border: `1.5px solid ${c.border}`,
                            background: c.surface,
                            color: c.muted,
                            opacity: 0.65,
                            transform: 'scale(0.94)',
                            cursor: 'pointer',
                            fontFamily: 'inherit',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            textAlign: 'center',
                            gap: 6,
                            transition: 'all 0.16s ease',
                          }}
                        >
                          <span style={{ fontSize: 28 }}>{prevCoach.emoji}</span>
                          <span style={{ fontSize: 12, fontWeight: 800, lineHeight: 1.2 }}>
                            {prevCoach.label}
                          </span>
                        </button>
                      )}

                      {/* Active Spotlight Coach Card */}
                      <div
                        style={{
                          borderRadius: 20,
                          padding: '22px 18px',
                          border: '2px solid #F89A1C',
                          background: isDark ? 'rgba(248, 154, 28, 0.14)' : '#FFFBEB',
                          color: c.text,
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          textAlign: 'center',
                          gap: 10,
                          boxShadow: isDark
                            ? '0 14px 30px rgba(0, 0, 0, 0.35)'
                            : '0 14px 30px rgba(248, 154, 28, 0.18)',
                        }}
                      >
                        <div
                          style={{
                            width: 64,
                            height: 64,
                            borderRadius: 20,
                            background: '#F89A1C',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: 34,
                            boxShadow: '0 8px 18px rgba(248, 154, 28, 0.32)',
                          }}
                        >
                          {activeCoach?.emoji}
                        </div>
                        <div>
                          <div style={{ fontSize: 18, fontWeight: 900 }}>{activeCoach?.label}</div>
                          {activeCoach?.tagline && (
                            <div style={{ fontSize: 12.5, color: c.muted, marginTop: 3 }}>
                              {activeCoach.tagline}
                            </div>
                          )}
                        </div>
                        <Pill tone="green">
                          <Check size={12} strokeWidth={3} /> Selected
                        </Pill>
                      </div>

                      {/* Next Coach Peek */}
                      {nextCoach && (
                        <button
                          type="button"
                          className="tv-carousel-peek"
                          onClick={() => setCharacterId(nextCoach.id)}
                          style={{
                            borderRadius: 16,
                            padding: '14px 10px',
                            border: `1.5px solid ${c.border}`,
                            background: c.surface,
                            color: c.muted,
                            opacity: 0.65,
                            transform: 'scale(0.94)',
                            cursor: 'pointer',
                            fontFamily: 'inherit',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            textAlign: 'center',
                            gap: 6,
                            transition: 'all 0.16s ease',
                          }}
                        >
                          <span style={{ fontSize: 28 }}>{nextCoach.emoji}</span>
                          <span style={{ fontSize: 12, fontWeight: 800, lineHeight: 1.2 }}>
                            {nextCoach.label}
                          </span>
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      className="tv-carousel-arrow"
                      aria-label="Next coach"
                      onClick={() => stepCoach(1)}
                      style={{
                        border: `1.5px solid ${c.border}`,
                        background: c.surface,
                        color: c.text,
                        boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
                      }}
                    >
                      <ChevronRight size={20} />
                    </button>
                  </div>

                  {/* Carousel Dot Indicators */}
                  <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 8 }}>
                    {characters.map((ch) => {
                      const isSel = ch.id === characterId;
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          aria-label={`Select ${ch.label}`}
                          title={ch.label}
                          onClick={() => setCharacterId(ch.id)}
                          style={{
                            width: isSel ? 28 : 10,
                            height: 10,
                            borderRadius: 999,
                            border: 'none',
                            padding: 0,
                            background: isSel ? '#F89A1C' : c.border,
                            cursor: 'pointer',
                            transition: 'all 0.18s ease',
                          }}
                        />
                      );
                    })}
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: 4 }}>
                  <ChunkyButton tone="orange" onClick={() => setJourneyStep('choose')}>
                    Continue with {activeCoach?.label || 'Coach'} <ArrowRight size={16} />
                  </ChunkyButton>
                </div>
              </>
            );
          })()}

          {/* ===============================================================
              STEP 2: CHOOSE — Calm phrase selection or custom input
             =============================================================== */}
          {journeyStep === 'choose' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 900, textTransform: 'uppercase', color: '#F89A1C', letterSpacing: '0.04em' }}>
                    Step 2 · Choose
                  </div>
                  <h2 style={{ margin: '2px 0 0', fontSize: 21, fontWeight: 900 }}>
                    What would you like to practice?
                  </h2>
                </div>
                <ChunkyButton
                  tone="orange"
                  size="sm"
                  onClick={() => openCreateModal(filterType === 'word' ? 'word' : 'phrase')}
                >
                  <Plus size={14} /> Add custom
                </ChunkyButton>
              </div>

              {/* Compact Filters */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                <select
                  value={selectedLang}
                  onChange={(e) => onSelectLanguage(e.target.value)}
                  style={{
                    padding: '6px 10px',
                    borderRadius: 10,
                    border: `1.5px solid ${c.border}`,
                    background: c.surface,
                    color: c.text,
                    fontWeight: 800,
                    fontSize: 12.5,
                    cursor: 'pointer',
                  }}
                >
                  {LANGUAGE_OPTIONS.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.flag} {l.label}
                    </option>
                  ))}
                </select>

                {(['all', 'word', 'phrase'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setFilterType(t)}
                    style={{
                      padding: '6px 11px',
                      borderRadius: 999,
                      border: `1.5px solid ${filterType === t ? '#0D3B84' : c.border}`,
                      background: filterType === t ? (isDark ? '#2F5FC4' : '#0D3B84') : 'transparent',
                      color: filterType === t ? '#FFFFFF' : c.text,
                      fontWeight: 800,
                      fontSize: 12,
                      cursor: 'pointer',
                    }}
                  >
                    {t === 'all' ? 'All' : t === 'word' ? 'Words' : 'Phrases'}
                  </button>
                ))}

                {(['all', 'Beginner', 'Intermediate', 'Advanced'] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setFilterDifficulty(d)}
                    style={{
                      padding: '6px 10px',
                      borderRadius: 999,
                      border: `1px solid ${filterDifficulty === d ? '#F89A1C' : c.border}`,
                      background: filterDifficulty === d ? 'rgba(248,154,28,0.16)' : 'transparent',
                      color: filterDifficulty === d ? '#F89A1C' : c.muted,
                      fontWeight: 700,
                      fontSize: 11.5,
                      cursor: 'pointer',
                    }}
                  >
                    {d === 'all' ? 'All Levels' : d}
                  </button>
                ))}
              </div>

              {/* Search or type custom phrase */}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ position: 'relative', flex: '1 1 220px' }}>
                  <Search
                    size={15}
                    color={c.muted}
                    style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)' }}
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter phrases by word or topic..."
                    style={{
                      width: '100%',
                      padding: '8px 12px 8px 34px',
                      borderRadius: 12,
                      border: `1.5px solid ${c.border}`,
                      background: c.surface,
                      color: c.text,
                      fontSize: 13,
                      fontWeight: 600,
                    }}
                  />
                </div>
              </div>

              {/* Calm Focused Phrase List (max height scrollable) */}
              <div
                className="tv-choice-grid"
                style={{ maxHeight: 270, overflowY: 'auto', paddingRight: 2 }}
              >
                {filteredItems.slice(0, 12).map((item) => {
                  const isSel = item.id === activeItemId;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        selectLibraryItemForPractice(item);
                        setJourneyStep('listen');
                      }}
                      style={{
                        textAlign: 'left',
                        padding: '12px 14px',
                        borderRadius: 14,
                        border: `2px solid ${isSel ? '#F89A1C' : c.border}`,
                        background: isSel
                          ? isDark
                            ? 'rgba(248,154,28,0.14)'
                            : '#FFFBEB'
                          : c.surface,
                        color: c.text,
                        cursor: 'pointer',
                        fontFamily: 'inherit',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                        <span style={{ fontSize: 10.5, fontWeight: 800, color: c.muted, textTransform: 'uppercase' }}>
                          {item.difficulty} · {item.category}
                        </span>
                        <StarRow earned={starsForScore(item.best_score || 0)} total={3} size={11} />
                      </div>
                      <div style={{ fontWeight: 900, fontSize: 14.5, lineHeight: 1.3 }}>{item.text}</div>
                    </button>
                  );
                })}
              </div>

              {/* Or Type Any Custom Sentence & Go */}
              <div
                style={{
                  display: 'flex',
                  gap: 8,
                  alignItems: 'center',
                  paddingTop: 10,
                  borderTop: `1px solid ${c.border}`,
                  flexWrap: 'wrap',
                }}
              >
                <input
                  type="text"
                  value={referenceText}
                  onChange={(e) => onChangeCustomText(e.target.value)}
                  placeholder="Or type any phrase here..."
                  style={{
                    flex: '1 1 200px',
                    minWidth: 0,
                    padding: '9px 12px',
                    borderRadius: 12,
                    border: `1.5px solid ${c.border}`,
                    background: c.surface,
                    color: c.text,
                    fontSize: 13.5,
                    fontWeight: 700,
                  }}
                />
                <ChunkyButton
                  tone="navy"
                  disabled={!referenceText.trim()}
                  onClick={() => setJourneyStep('listen')}
                >
                  Practice this <ArrowRight size={15} />
                </ChunkyButton>
              </div>
            </>
          )}

          {/* ===============================================================
              STEP 2: LISTEN — Hear the coach & optionally hide the words
             =============================================================== */}
          {journeyStep === 'listen' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 900, textTransform: 'uppercase', color: '#F89A1C', letterSpacing: '0.04em' }}>
                    Step 3 · Listen
                  </div>
                  <h2 style={{ margin: '2px 0 0', fontSize: 21, fontWeight: 900 }}>
                    Listen & watch {activeCoach?.label || 'your coach'}
                  </h2>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    type="button"
                    onClick={() => setHideWords((v) => !v)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '6px 11px',
                      borderRadius: 999,
                      border: `1.5px solid ${hideWords ? '#8B5CF6' : c.border}`,
                      background: hideWords ? 'rgba(139, 92, 246, 0.16)' : c.surface,
                      color: hideWords ? '#7C3AED' : c.text,
                      fontWeight: 800,
                      fontSize: 12,
                      cursor: 'pointer',
                    }}
                  >
                    {hideWords ? <Eye size={14} /> : <EyeOff size={14} />}
                    {hideWords ? 'Show words' : 'Hide words'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setJourneyStep('choose')}
                    style={{
                      padding: '6px 10px',
                      borderRadius: 999,
                      border: `1.5px solid ${c.border}`,
                      background: c.surface,
                      color: c.muted,
                      fontWeight: 800,
                      fontSize: 12,
                      cursor: 'pointer',
                    }}
                  >
                    Change
                  </button>
                </div>
              </div>

              {/* Clean, Distraction-Free Target Phrase Stage (No phoneme clutter) */}
              <div
                onClick={hideWords ? () => setHideWords(false) : undefined}
                style={{
                  flex: 1,
                  minHeight: 165,
                  borderRadius: 18,
                  padding: '24px 20px',
                  background: isDark ? '#0F172A' : '#F8FAFC',
                  border: `1.5px solid ${c.border}`,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  textAlign: 'center',
                  gap: 12,
                  cursor: hideWords ? 'pointer' : 'default',
                }}
              >
                {hideWords ? (
                  <>
                    <div style={{ fontSize: 30, letterSpacing: 6, fontWeight: 900, color: c.muted }}>
                      • • • • •
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: c.muted }}>
                      Words hidden — listen to {activeCoach?.label || 'the coach'} and watch the mouth shape (tap to peek)
                    </div>
                  </>
                ) : (
                  <>
                    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 10 }}>
                      {displayWords.map((w, idx) => {
                        const isSpk = speakingWordIdx === idx;
                        return (
                          <button
                            key={`${w.word}-${idx}`}
                            type="button"
                            className={isSpk ? 'tv-speaking-word-Active' : undefined}
                            onClick={() => {
                              setSelectedWordIdx(idx);
                              animateWordVisemes(w, 420);
                              speakCoachPhrase(w.word);
                            }}
                            style={{
                              padding: '8px 14px',
                              borderRadius: 14,
                              border: `2px solid ${isSpk ? '#F89A1C' : 'transparent'}`,
                              background: isSpk ? 'rgba(248,154,28,0.22)' : 'transparent',
                              color: isSpk ? (isDark ? '#FDE68A' : '#9A3412') : c.text,
                              fontFamily: 'inherit',
                              fontSize: 'clamp(22px, 3vw, 28px)',
                              fontWeight: 900,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              transition: 'all 0.15s ease',
                            }}
                          >
                            {isSpk && (
                              <span className="tv-eq-bars">
                                <span />
                                <span />
                                <span />
                              </span>
                            )}
                            <span>{w.word}</span>
                          </button>
                        );
                      })}
                    </div>
                    {activeLibraryItem?.meaning_or_tip && (
                      <div style={{ fontSize: 13, color: c.muted, maxWidth: 460 }}>
                        {activeLibraryItem.meaning_or_tip}
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Listen Controls + Next Step */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <ChunkyButton
                    tone="navy"
                    onClick={() => speakCoachPhrase()}
                    disabled={isRecording || isAnalyzing}
                  >
                    <Volume2 size={17} /> Listen
                  </ChunkyButton>

                  <button
                    type="button"
                    onClick={() => setSpeechSpeed((s) => (s === 1.0 ? 0.75 : 1.0))}
                    style={{
                      padding: '10px 14px',
                      borderRadius: 12,
                      border: `1.5px solid ${speechSpeed < 1 ? '#F89A1C' : c.border}`,
                      background: speechSpeed < 1 ? 'rgba(248,154,28,0.16)' : c.surface,
                      color: speechSpeed < 1 ? '#F89A1C' : c.text,
                      fontWeight: 800,
                      fontSize: 12.5,
                      cursor: 'pointer',
                    }}
                  >
                    {speechSpeed === 1.0 ? '⚡ 1.0x Normal' : '🐢 0.75x Slow'}
                  </button>
                </div>

                <ChunkyButton
                  tone={hasListened ? 'orange' : 'soft'}
                  onClick={() => setJourneyStep('speak')}
                >
                  I'm ready to speak <ArrowRight size={16} />
                </ChunkyButton>
              </div>
            </>
          )}

          {/* ===============================================================
              STEP 3: SPEAK — Focused recording stage
             =============================================================== */}
          {journeyStep === 'speak' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 900, textTransform: 'uppercase', color: '#F89A1C', letterSpacing: '0.04em' }}>
                    Step 4 · Speak
                  </div>
                  <h2 style={{ margin: '2px 0 0', fontSize: 21, fontWeight: 900 }}>
                    Say it in your own voice
                  </h2>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    type="button"
                    onClick={() => setHideWords((v) => !v)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '6px 11px',
                      borderRadius: 999,
                      border: `1.5px solid ${hideWords ? '#8B5CF6' : c.border}`,
                      background: hideWords ? 'rgba(139, 92, 246, 0.16)' : c.surface,
                      color: hideWords ? '#7C3AED' : c.text,
                      fontWeight: 800,
                      fontSize: 12,
                      cursor: 'pointer',
                    }}
                  >
                    {hideWords ? <Eye size={14} /> : <EyeOff size={14} />}
                    {hideWords ? 'Show words' : 'Hide words'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setJourneyStep('listen')}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      padding: '6px 10px',
                      borderRadius: 999,
                      border: `1.5px solid ${c.border}`,
                      background: c.surface,
                      color: c.muted,
                      fontWeight: 800,
                      fontSize: 12,
                      cursor: 'pointer',
                    }}
                  >
                    <ArrowLeft size={13} /> Listen again
                  </button>
                </div>
              </div>

              {/* Clean Prompt Card */}
              <div
                onClick={hideWords ? () => setHideWords(false) : undefined}
                style={{
                  flex: 1,
                  minHeight: 150,
                  borderRadius: 18,
                  padding: '22px 20px',
                  background: isDark ? '#0F172A' : '#F8FAFC',
                  border: `1.5px solid ${isRecording ? '#DC2626' : c.border}`,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  textAlign: 'center',
                  gap: 14,
                  cursor: hideWords ? 'pointer' : 'default',
                }}
              >
                {hideWords ? (
                  <>
                    <div style={{ fontSize: 28, letterSpacing: 6, fontWeight: 900, color: c.muted }}>
                      • • • • •
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: c.muted }}>
                      Speaking from memory — tap here if you need to peek
                    </div>
                  </>
                ) : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
                    {displayWords.map((w, idx) => {
                      const isSpk = speakingWordIdx === idx;
                      return (
                        <span
                          key={`${w.word}-${idx}`}
                          className={isSpk ? 'tv-speaking-word-Active' : undefined}
                          style={{
                            padding: '6px 12px',
                            borderRadius: 14,
                            border: `2px solid ${isSpk ? '#F89A1C' : 'transparent'}`,
                            background: isSpk ? 'rgba(248,154,28,0.22)' : 'transparent',
                            color: isSpk ? (isDark ? '#FDE68A' : '#9A3412') : c.text,
                            fontSize: 'clamp(22px, 3vw, 28px)',
                            fontWeight: 900,
                            lineHeight: 1.3,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            transition: 'all 0.15s ease',
                          }}
                        >
                          {isSpk && (
                            <span className="tv-eq-bars">
                              <span />
                              <span />
                              <span />
                            </span>
                          )}
                          <span>{w.word}</span>
                        </span>
                      );
                    })}
                  </div>
                )}

                {isRecording && (
                  <div style={{ width: '100%', maxWidth: 340, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ height: 9, borderRadius: 99, background: isDark ? '#1E293B' : '#E2E8F0', overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${liveMicLevel}%`,
                          height: '100%',
                          background: 'linear-gradient(90deg, #22C55E, #F89A1C)',
                          transition: 'width 0.06s linear',
                        }}
                      />
                    </div>
                    <span style={{ fontSize: 12, fontWeight: 700, color: '#DC2626' }}>
                      {autoStopVad ? 'Listening — I will score automatically when you finish' : 'Tap Stop when done'}
                    </span>
                  </div>
                )}
              </div>

              {errorMsg && (
                <div
                  style={{
                    padding: '9px 12px',
                    borderRadius: 12,
                    background: 'rgba(220,38,38,0.12)',
                    color: '#DC2626',
                    fontSize: 13,
                    fontWeight: 700,
                  }}
                >
                  ⚠️ {errorMsg}
                </div>
              )}

              {/* Primary Mic CTA + Secondary Options */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {!isRecording ? (
                  <ChunkyButton tone="orange" fullWidth onClick={startRecording} disabled={isAnalyzing}>
                    <Mic size={18} /> {isAnalyzing ? 'Scoring...' : 'Tap to Speak'}
                  </ChunkyButton>
                ) : (
                  <ChunkyButton tone="red" fullWidth onClick={stopRecordingAndScore}>
                    <Square size={18} /> Stop & Score
                  </ChunkyButton>
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <ChunkyButton
                    tone="soft"
                    size="sm"
                    onClick={startGuidedPractice}
                    disabled={isRecording || isAnalyzing}
                  >
                    <Sparkles size={14} /> 3-2-1 Count me in
                  </ChunkyButton>

                  <label style={{ cursor: 'pointer' }} title="Upload a WAV file">
                    <input
                      type="file"
                      accept="audio/wav,audio/*"
                      onChange={handleFileUpload}
                      style={{ display: 'none' }}
                    />
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        padding: '7px 12px',
                        borderRadius: 10,
                        border: `1.5px solid ${c.border}`,
                        fontSize: 12,
                        fontWeight: 700,
                        color: c.muted,
                      }}
                    >
                      <Upload size={14} /> Upload recording
                    </span>
                  </label>
                </div>
              </div>
            </>
          )}

          {/* ===============================================================
              STEP 4: REVIEW — Score + 1 clear tip; details tucked behind toggle
             =============================================================== */}
          {journeyStep === 'review' && !assessResult && (
            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                gap: 14,
                padding: '24px 16px',
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 900, textTransform: 'uppercase', color: '#16A34A', letterSpacing: '0.04em' }}>
                Step 5 · Review
              </div>
              <h2 style={{ margin: 0, fontSize: 21, fontWeight: 900 }}>
                Your feedback appears here
              </h2>
              <p style={{ margin: 0, fontSize: 13.5, color: c.muted, maxWidth: 360, lineHeight: 1.5 }}>
                Once you record your voice in Step 4, you’ll see your score, star rating, and a clear tip from {activeCoach?.label || 'your coach'}.
              </p>
              <ChunkyButton tone="orange" onClick={() => setJourneyStep('speak')}>
                <Mic size={16} /> Go to Speak
              </ChunkyButton>
            </div>
          )}

          {journeyStep === 'review' && assessResult && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 900, textTransform: 'uppercase', color: '#16A34A', letterSpacing: '0.04em' }}>
                    Step 5 · Review
                  </div>
                  <h2 style={{ margin: '2px 0 0', fontSize: 21, fontWeight: 900 }}>
                    {assessResult.overall_score >= 90
                      ? 'Outstanding!'
                      : assessResult.overall_score >= 75
                      ? 'Great progress!'
                      : 'Nice try — let’s polish it'}
                  </h2>
                </div>

                <div style={{ display: 'flex', gap: 6 }}>
                  <ChunkyButton tone="soft" size="sm" onClick={() => stepDeckItem(-1)}>
                    <ChevronLeft size={15} />
                  </ChunkyButton>
                  <ChunkyButton
                    tone="navy"
                    size="sm"
                    onClick={() => {
                      stepDeckItem(1);
                      setJourneyStep('listen');
                    }}
                  >
                    Next phrase <ChevronRight size={15} />
                  </ChunkyButton>
                </div>
              </div>

              {/* Clean Score & Single Coach Takeaway Card */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 18,
                  padding: '18px 20px',
                  borderRadius: 18,
                  background: isDark ? '#0F172A' : '#F8FAFC',
                  border: `1.5px solid ${c.border}`,
                  flexWrap: 'wrap',
                }}
              >
                <ProgressRing
                  value={assessResult.overall_score}
                  size={84}
                  stroke={8}
                  color={
                    assessResult.overall_score >= 85
                      ? '#16A34A'
                      : assessResult.overall_score >= 65
                      ? '#F89A1C'
                      : '#DC2626'
                  }
                />
                <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                  <div style={{ marginBottom: 6 }}>
                    <StarRow earned={starsForScore(assessResult.overall_score)} total={3} size={18} />
                  </div>
                  {reviewTopTip && (
                    <>
                      <div style={{ fontSize: 15, fontWeight: 900, marginBottom: 3 }}>
                        {reviewTopTip.title}
                      </div>
                      <div style={{ fontSize: 13.5, color: c.muted, lineHeight: 1.45 }}>
                        {reviewTopTip.detail}
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Live Word Pop Strip while playing recording (even if details are collapsed) */}
              {isPlayingMyVoice && !showSoundDetails && (
                <div
                  className="tv-word-tiles-stage"
                  style={{
                    background: isDark ? '#0F172A' : '#F8FAFC',
                    border: `1.5px solid ${c.border}`,
                  }}
                >
                  {displayWords.map((w: any, idx: number) => {
                    const isSpk = speakingWordIdx === idx;
                    const statusColor =
                      w.status === 'correct'
                        ? '#16A34A'
                        : w.status === 'warning'
                        ? '#D97706'
                        : w.status === 'mispronounced' || w.status === 'omitted'
                        ? '#DC2626'
                        : '#0D3B84';
                    return (
                      <span
                        key={`${w.word}-${idx}`}
                        className={isSpk ? 'tv-speaking-word-Active' : undefined}
                        style={{
                          padding: '7px 13px',
                          borderRadius: 12,
                          border: `2px solid ${isSpk ? '#F89A1C' : statusColor}`,
                          background: isSpk ? 'rgba(248,154,28,0.22)' : c.card,
                          color: c.text,
                          fontWeight: 900,
                          fontSize: 16,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          transition: 'all 0.15s ease',
                        }}
                      >
                        {isSpk && (
                          <span className="tv-eq-bars">
                            <span />
                            <span />
                            <span />
                          </span>
                        )}
                        <span>{w.word}</span>
                      </span>
                    );
                  })}
                </div>
              )}

              {/* Primary Review Actions */}
              <div className="tv-action-bar">
                {recordedAudioUrl && (
                  <ChunkyButton
                    tone="green"
                    onClick={playMyVoice}
                    disabled={isRecording || isPlayingMyVoice}
                  >
                    <Play size={16} /> {isPlayingMyVoice ? 'Playing...' : 'Hear My Voice'}
                  </ChunkyButton>
                )}
                <ChunkyButton tone="orange" onClick={() => setJourneyStep('speak')}>
                  <Mic size={16} /> Try Again
                </ChunkyButton>
                <div style={{ marginLeft: 'auto' }}>
                  <ChunkyButton tone="soft" onClick={() => setShowSoundDetails((v) => !v)}>
                    {showSoundDetails ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    {showSoundDetails ? 'Hide word & sound details' : 'Show word & sound details'}
                  </ChunkyButton>
                </div>
              </div>

              {/* On-Demand Word & Sound Guide (Hidden until expanded!) */}
              {showSoundDetails && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingTop: 4 }}>
                  <div
                    className="tv-word-tiles-stage"
                    style={{
                      background: isDark ? '#0F172A' : '#F8FAFC',
                      border: `1.5px solid ${c.border}`,
                    }}
                  >
                    {displayWords.map((w: any, idx: number) => {
                      const isSel = selectedWordIdx === idx;
                      const isSpk = speakingWordIdx === idx;
                      const statusColor =
                        w.status === 'correct'
                          ? '#16A34A'
                          : w.status === 'warning'
                          ? '#D97706'
                          : w.status === 'mispronounced' || w.status === 'omitted'
                          ? '#DC2626'
                          : '#0D3B84';
                      return (
                        <button
                          key={`${w.word}-${idx}`}
                          type="button"
                          className={isSpk ? 'tv-speaking-word-Active' : undefined}
                          onClick={() => {
                            setSelectedWordIdx(idx);
                            playSelectedWordSlice(w, idx);
                          }}
                          style={{
                            padding: '8px 13px',
                            borderRadius: 12,
                            border: `2px solid ${isSpk ? '#F89A1C' : isSel ? statusColor : c.border}`,
                            background: isSpk
                              ? 'rgba(248,154,28,0.22)'
                              : isSel
                              ? isDark
                                ? '#1E293B'
                                : '#FFFFFF'
                              : c.card,
                            color: c.text,
                            fontFamily: 'inherit',
                            cursor: 'pointer',
                            textAlign: 'center',
                            transition: 'all 0.15s ease',
                          }}
                        >
                          {typeof w.score === 'number' && (
                            <div style={{ fontSize: 10.5, fontWeight: 900, color: statusColor }}>
                              {w.score}%
                            </div>
                          )}
                          <div style={{ fontSize: 17, fontWeight: 900, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            {isSpk && (
                              <span className="tv-eq-bars">
                                <span />
                                <span />
                                <span />
                              </span>
                            )}
                            <span>{w.word}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {currentInspectWord && (
                    <div className="tv-phoneme-grid">
                      {(currentInspectWord.phonemes || []).map((p: any, pIdx: number) => {
                        const isStr = typeof p === 'string';
                        const expectedSym = isStr ? p : p.expected || '';
                        const heardSym = isStr ? p : p.heard || '∅';
                        const score = isStr ? null : p.gop_score;
                        const hasErr = !isStr && p.error !== null;
                        const guide = FRIENDLY_PHONEME_GUIDES[expectedSym];
                        const diffTip = !isStr ? p.articulatory_diff : null;
                        return (
                          <div
                            key={pIdx}
                            onClick={() => setAvatarViseme(ipaToViseme(expectedSym))}
                            style={{
                              padding: '10px 12px',
                              borderRadius: 12,
                              border: `1.5px solid ${
                                score === null
                                  ? c.border
                                  : !hasErr
                                  ? 'rgba(22,163,74,0.45)'
                                  : 'rgba(220,38,38,0.55)'
                              }`,
                              background: c.surface,
                              cursor: 'pointer',
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                              <span style={{ fontFamily: 'monospace', fontWeight: 800, fontSize: 13 }}>
                                /{expectedSym}/ {hasErr ? `→ /${heardSym}/` : ''}
                              </span>
                              {score !== null && (
                                <span style={{ fontSize: 12, fontWeight: 900, color: !hasErr ? '#16A34A' : '#DC2626' }}>
                                  {score}%
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: 12, color: c.muted, lineHeight: 1.4 }}>
                              {diffTip || guide?.howTo || 'Tap to preview mouth shape.'}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {assessResult.connected_speech && (
                    <div
                      style={{
                        padding: '10px 12px',
                        borderRadius: 12,
                        background: isDark ? 'rgba(14,165,233,0.1)' : '#F0F9FF',
                        border: '1px solid rgba(14,165,233,0.3)',
                        fontSize: 12,
                      }}
                    >
                      <strong>Word Flow ({assessResult.connected_speech.linking_score}%):</strong>{' '}
                      {intonationLabels[assessResult.connected_speech.intonation_type] ||
                        assessResult.connected_speech.intonation_type}
                      {' — '}
                      {assessResult.connected_speech.summary_tip}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </GameCard>
      </div>
    </>
  );
}
