import { createDeletedRecord } from '../lib/sync/deletion';
/**
 * 꿈 데이터 상태 관리 스토어
 * 1단계: 로컬 스토리지 기반
 */
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { generateId } from '../lib/utils/id';
import { getTodayString, toDateString } from '../lib/utils/date';
import { analyzeDream } from '../lib/ai/analyzeDream';
import { zustandStorage } from '../lib/adapters/storage';
import logger from '../lib/utils/logger';
import useSymbolStore from './useSymbolStore';
import analytics from '../lib/adapters/analytics';
import { createSyncMetadata, createUpdatedSyncMetadata } from '../lib/sync/metadata';
import { queueDelete, queueUpsert } from '../lib/offline/syncHelpers';

const pendingAnalyses = new Map();

const useDreamStore = create(
  persist(
    (set, get) => ({
      // 상태
      dreams: [],
      isLoading: false,
      isAnalyzing: false,
      error: null,

      // 액션
      /**
       * 새 꿈 기록 추가
       * @param {Object} params
       * @param {string} params.content - 꿈 내용
       * @param {string} [params.voiceUrl] - 음성 녹음 URL
       * @param {string} params.userId - 사용자 ID
       * @param {boolean} [params.autoAnalyze=true] - 자동 분석 여부
       * @param {string} [params.date] - 꿈 날짜 (YYYY-MM-DD). 미지정 시 오늘 날짜 사용.
       */
      addDream: async ({ content, voiceUrl, userId, autoAnalyze = true, date: dateOverride }) => {
        set({ isLoading: true, error: null });

        const today = dateOverride || getTodayString();

        // Q3 dedup guard: (user_id, dream_date) 자연키 — 같은 날짜에 이미 꿈이 있으면
        // 새 레코드를 생성하지 않고 기존 레코드를 upsert한다.
        // 이는 DB의 dreams_user_date_unique + LWW 트리거 동작을 앱 계층에서 미러링한다.
        // 삭제 후 다시 기록해도 DB natural key의 기존 ID를 재사용한다.
        const existingDream = get().dreams.find(
          (d) => d.userId === userId && d.date === today
        );

        if (existingDream) {
          if (existingDream.content !== content) {
            pendingAnalyses.delete(existingDream.id);
            useSymbolStore.getState().removeDreamReferences(userId, existingDream.id);
          }
          const updatedDream = {
            ...existingDream,
            content,
            analysis: existingDream.content === content ? existingDream.analysis : null,
            voiceUrl: voiceUrl !== undefined ? (voiceUrl || existingDream.voiceUrl) : existingDream.voiceUrl,
            ...createUpdatedSyncMetadata(existingDream),
          };
          set((state) => ({
            dreams: state.dreams.map((d) => (d.id === existingDream.id ? updatedDream : d)),
            isLoading: false,
            isAnalyzing: pendingAnalyses.size > 0,
          }));
          queueUpsert('dreams', updatedDream);
          analytics.track(analytics.events.DREAM_CREATE_COMPLETE, {
            content_length: content.length,
            has_voice: Boolean(voiceUrl),
          });
          if (autoAnalyze) {
            get().analyzeDream(existingDream.id);
          }
          return updatedDream;
        }

        const now = new Date().toISOString();
        const dream = {
          id: generateId(),
          userId,
          content,
          voiceUrl: voiceUrl || null,
          date: today,
          analysis: null,
          createdAt: now,
          ...createSyncMetadata({ updatedAt: now }),
        };

        set((state) => ({
          dreams: [dream, ...state.dreams],
          isLoading: false,
        }));
        queueUpsert('dreams', dream);

        analytics.track(analytics.events.DREAM_CREATE_COMPLETE, {
          content_length: content.length,
          has_voice: Boolean(voiceUrl),
        });
        analytics.incrementUserProperty('total_dreams', 1);

        // 자동 분석
        if (autoAnalyze) {
          get().analyzeDream(dream.id);
        }

        return dream;
      },

      /**
       * 꿈 분석 실행
       * @param {string} dreamId
       */
      analyzeDream: async (dreamId) => {
        const dream = get().getDreamById(dreamId);

        if (!dream) {
          logger.error('Dream not found:', dreamId);
          return;
        }

        const request = Symbol(dreamId);
        pendingAnalyses.set(dreamId, request);
        set({ isAnalyzing: true });

        let result;
        try {
          result = await analyzeDream(dream.content);
        } catch (error) {
          result = { success: false, error: error?.message || '꿈 분석에 실패했습니다.' };
        }
        if (pendingAnalyses.get(dreamId) !== request) return;
        pendingAnalyses.delete(dreamId);
        const currentDream = get().getDreamById(dreamId);
        if (!currentDream || currentDream.content !== dream.content || currentDream.userId !== dream.userId) {
          set({ isAnalyzing: pendingAnalyses.size > 0 });
          return;
        }

        if (result.success) {
          const analysis = result.data;

          set((state) => ({
            dreams: state.dreams.map(d =>
              d.id === dreamId
                ? { ...d, analysis, ...createSyncMetadata() }
                : d
            ),
            isAnalyzing: pendingAnalyses.size > 0,
          }));
          const updatedDream = get().getDreamById(dreamId);
          if (updatedDream) {
            queueUpsert('dreams', updatedDream);
          }

          // 분석 성공 시 심볼 사전 자동 동기화
          if (dream.userId && Array.isArray(analysis?.symbols)) {
            useSymbolStore.getState().syncSymbolsFromAnalysis(
              dream.userId,
              dreamId,
              analysis.symbols,
            );
          }

          analytics.track(analytics.events.DREAM_ANALYSIS_COMPLETE, {
            symbols_count: Array.isArray(analysis?.symbols) ? analysis.symbols.length : 0,
            emotions_count: Array.isArray(analysis?.emotions) ? analysis.emotions.length : 0,
          });
        } else {
          set({
            isAnalyzing: pendingAnalyses.size > 0,
            error: result.error,
          });
        }
      },

      /**
       * 꿈 내용 수정
       * @param {string} dreamId
       * @param {string} content
       */
      updateDreamContent: (dreamId, content) => {
        const existing = get().getDreamById(dreamId);
        if (!existing || existing.content === content) return;
        pendingAnalyses.delete(dreamId);
        useSymbolStore.getState().removeDreamReferences(existing.userId, dreamId);
        set((state) => ({
          dreams: state.dreams.map(d =>
            d.id === dreamId
              ? { ...d, content, analysis: null, ...createSyncMetadata() }
              : d
          ),
          isAnalyzing: pendingAnalyses.size > 0,
        }));
        const updatedDream = get().getDreamById(dreamId);
        if (updatedDream) {
          queueUpsert('dreams', updatedDream);
        }
      },

      /**
       * 꿈 삭제 (심볼 cascading delete 포함)
       * @param {string} dreamId
       */
      deleteDream: (dreamId) => {
        const dream = get().getDreamById(dreamId);
        if (!dream) return;
        pendingAnalyses.delete(dreamId);
        const deleted = createDeletedRecord('dreams', dream);
        set((state) => ({
          dreams: state.dreams.map(d => d.id === dreamId ? deleted : d),
          isAnalyzing: pendingAnalyses.size > 0,
        }));
        useSymbolStore.getState().removeDreamReferences(dream.userId, dreamId);
        queueDelete('dreams', deleted);
      },

      /**
       * 특정 꿈 조회
       * @param {string} dreamId
       * @returns {Object|undefined}
       */
      getDreamById: (dreamId) => {
        return get().dreams.find(d => d.id === dreamId && !d.deletedAt);
      },

      /**
       * 사용자의 모든 꿈 조회
       * @param {string} userId
       * @returns {Array}
       */
      getDreamsByUser: (userId) => {
        return get().dreams.filter(d => d.userId === userId && !d.deletedAt);
      },

      /**
       * 최근 N일간의 꿈 조회
       * @param {string} userId
       * @param {number} days
       * @returns {Array}
       */
      getRecentDreams: (userId, days = 7) => {
        const cutoffDate = new Date();
        cutoffDate.setDate(cutoffDate.getDate() - (days - 1));
        cutoffDate.setHours(0, 0, 0, 0);

        return get().dreams.filter(d =>
          d.userId === userId &&
          !d.deletedAt &&
          new Date(`${d.date || toDateString(new Date(d.createdAt))}T00:00:00`) >= cutoffDate
        );
      },

      /**
       * 오늘의 꿈 조회
       * @param {string} userId
       * @returns {Array}
       */
      getTodayDreams: (userId) => {
        const today = getTodayString();
        return get().dreams.filter(d =>
          d.userId === userId &&
          !d.deletedAt &&
          (d.date || toDateString(new Date(d.createdAt))) === today
        );
      },

      /**
       * 특정 날짜의 꿈 조회
       * @param {string} userId
       * @param {string} date - YYYY-MM-DD
       * @returns {Array}
       */
      getDreamsByDate: (userId, date) => {
        return get().dreams.filter(d =>
          d.userId === userId &&
          !d.deletedAt &&
          (d.date || toDateString(new Date(d.createdAt))) === date
        );
      },

      /**
       * 모든 심볼 추출 (사용자별)
       * @param {string} userId
       * @returns {Array}
       */
      getAllSymbols: (userId) => {
        const dreams = get().dreams.filter(d => d.userId === userId && !d.deletedAt && d.analysis);
        const symbolMap = new Map();

        for (const dream of dreams) {
          if (dream.analysis?.symbols) {
            for (const symbol of dream.analysis.symbols) {
              const existing = symbolMap.get(symbol.name);
              if (existing) {
                existing.count++;
                existing.dreamIds.push(dream.id);
              } else {
                symbolMap.set(symbol.name, {
                  name: symbol.name,
                  meaning: symbol.meaning,
                  count: 1,
                  dreamIds: [dream.id],
                });
              }
            }
          }
        }

        return Array.from(symbolMap.values())
          .sort((a, b) => b.count - a.count);
      },

      /**
       * 에러 초기화
       */
      clearError: () => {
        set({ error: null });
      },

      /**
       * 상태 초기화 (개발용)
       */
      cancelPendingAnalyses: (userId) => {
        for (const dream of get().dreams) {
          if (dream.userId === userId) pendingAnalyses.delete(dream.id);
        }
        set({ isAnalyzing: pendingAnalyses.size > 0 });
      },

      reset: () => {
        pendingAnalyses.clear();
        set({
          dreams: [],
          isLoading: false,
          isAnalyzing: false,
          error: null,
        });
      },
    }),
    {
      name: 'dreams',
      version: 1,
      storage: createJSONStorage(() => zustandStorage),
      partialize: (state) => ({
        dreams: state.dreams,
      }),
      migrate: (persisted, version) => {
        if (version === 0) return { .../** @type {any} */ (persisted) };
        return persisted;
      },
    }
  )
);

export default useDreamStore;
