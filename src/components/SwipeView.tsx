import React, { useRef } from "react";
import { GestureResponderEvent, PanResponder, PanResponderGestureState, View, ViewProps } from "react-native";

type Props = ViewProps & {
  onSwipeLeft?(): void;
  onSwipeRight?(): void;
  onSwipeUp?(): void;
  onSwipeDown?(): void;
};

// A swipe is a single-touch drag faster than 0.3 px/ms that stays within 80px of its axis.
const VELOCITY_THRESHOLD = 0.3;
const OFFSET_THRESHOLD = 80;
const CLICK_THRESHOLD = 5;

const isValid = (velocity: number, offset: number) => Math.abs(velocity) > VELOCITY_THRESHOLD && Math.abs(offset) < OFFSET_THRESHOLD;

export const SwipeView = ({ onSwipeLeft, onSwipeRight, onSwipeUp, onSwipeDown, ...viewProps }: Props) => {
  const handlers = useRef({ onSwipeLeft, onSwipeRight, onSwipeUp, onSwipeDown });
  handlers.current = { onSwipeLeft, onSwipeRight, onSwipeUp, onSwipeDown };

  const panResponder = useRef(PanResponder.create({
    onStartShouldSetPanResponder: (e, g) => shouldSet(e, g),
    onMoveShouldSetPanResponder: (e, g) => shouldSet(e, g),
    onPanResponderRelease: (_e, g) => onEnd(g),
    onPanResponderTerminate: (_e, g) => onEnd(g)
  })).current;

  function shouldSet(e: GestureResponderEvent, g: PanResponderGestureState) {
    return e.nativeEvent.touches.length === 1 && !(Math.abs(g.dx) < CLICK_THRESHOLD && Math.abs(g.dy) < CLICK_THRESHOLD);
  }

  function onEnd({ dx, dy, vx, vy }: PanResponderGestureState) {
    const h = handlers.current;
    if (isValid(vx, dy)) (dx > 0 ? h.onSwipeRight : h.onSwipeLeft)?.();
    else if (isValid(vy, dx)) (dy > 0 ? h.onSwipeDown : h.onSwipeUp)?.();
  }

  return <View {...viewProps} {...panResponder.panHandlers} />;
};
