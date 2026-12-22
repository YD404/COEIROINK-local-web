import { useCallback, useRef, useState } from 'react';
import type React from 'react';

export interface ReorderState {
  draggingIndex: number | null;
  overIndex: number | null;
}

export interface HandlePointerProps {
  'data-reorder-handle': 'true';
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerMove: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerUp: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerCancel: (e: React.PointerEvent<HTMLElement>) => void;
  onClick: (e: React.MouseEvent<HTMLElement>) => void;
}

/**
 * ドラッグハンドル専用の Pointer Events 並び替えフック。
 * テキスト選択やボタン操作、親要素のクリックと干渉しないよう、
 * ハンドル要素でポインタを捕捉し、ドロップ時に1回だけ順序を確定する。
 */
export function usePointerReorder(
  itemCount: number,
  onReorder: (fromIndex: number, toIndex: number) => void,
) {
  const [state, setState] = useState<ReorderState>({ draggingIndex: null, overIndex: null });
  const itemRefs = useRef<Map<number, HTMLElement>>(new Map());
  const activeRef = useRef<{
    pointerId: number;
    fromIndex: number;
    overIndex: number;
  } | null>(null);
  const lastInteractionAtRef = useRef(0);

  const isRecentHandleInteraction = useCallback(() => Date.now() - lastInteractionAtRef.current < 150, []);

  const setItemRef = useCallback(
    (index: number) => (el: HTMLElement | null) => {
      if (el) {
        itemRefs.current.set(index, el);
      } else {
        itemRefs.current.delete(index);
      }
    },
    [],
  );

  const computeTargetIndex = useCallback(
    (clientY: number, fallback: number): number => {
      const rects: { index: number; midY: number }[] = [];
      for (let i = 0; i < itemCount; i++) {
        const el = itemRefs.current.get(i);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        rects.push({ index: i, midY: r.top + r.height / 2 });
      }
      if (rects.length === 0) return fallback;
      for (const item of rects) {
        if (clientY < item.midY) {
          return item.index;
        }
      }
      return rects[rects.length - 1].index;
    },
    [itemCount],
  );

  const getHandleProps = useCallback(
    (index: number): HandlePointerProps => ({
      'data-reorder-handle': 'true',
      onPointerDown: (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        lastInteractionAtRef.current = Date.now();
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // 一部環境で setPointerCapture が失敗しても継続する
        }
        activeRef.current = {
          pointerId: e.pointerId,
          fromIndex: index,
          overIndex: index,
        };
        setState({ draggingIndex: index, overIndex: index });
      },
      onPointerMove: (e) => {
        const active = activeRef.current;
        if (!active || active.pointerId !== e.pointerId) return;
        e.preventDefault();
        e.stopPropagation();
        const nextOver = computeTargetIndex(e.clientY, active.overIndex);
        if (nextOver !== active.overIndex) {
          active.overIndex = nextOver;
          setState({ draggingIndex: active.fromIndex, overIndex: nextOver });
        }
      },
      onPointerUp: (e) => {
        const active = activeRef.current;
        if (!active || active.pointerId !== e.pointerId) return;
        e.preventDefault();
        e.stopPropagation();
        lastInteractionAtRef.current = Date.now();
        try {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {
          // 無視
        }
        const { fromIndex, overIndex } = active;
        activeRef.current = null;
        setState({ draggingIndex: null, overIndex: null });
        if (fromIndex !== overIndex) {
          onReorder(fromIndex, overIndex);
        }
      },
      onPointerCancel: (e) => {
        const active = activeRef.current;
        if (!active || active.pointerId !== e.pointerId) return;
        lastInteractionAtRef.current = Date.now();
        try {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {
          // 無視
        }
        activeRef.current = null;
        setState({ draggingIndex: null, overIndex: null });
      },
      onClick: (e) => {
        e.stopPropagation();
      },
    }),
    [computeTargetIndex, onReorder],
  );

  return {
    draggingIndex: state.draggingIndex,
    overIndex: state.overIndex,
    setItemRef,
    getHandleProps,
    isRecentHandleInteraction,
  };
}
