import React, { useEffect, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, Text, View } from "react-native";
import { Colors, Typography } from "../helpers/Styles";
import { DimensionHelper } from "../helpers/DimensionHelper";

const SHOW_DURATION_MS = 3000;

type Props = {
  title?: string;
  triggerKey: string | number;
  enabled?: boolean;
  visible?: boolean;
};

export const SlideTitleToast = ({ title, triggerKey, enabled = false, visible = true }: Props) => {
  const trimmed = title?.trim() || "";
  const [renderedTitle, setRenderedTitle] = useState("");
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(-12)).current;

  useEffect(() => {
    opacity.stopAnimation();
    translateY.stopAnimation();

    if (!enabled || !visible || !trimmed) {
      opacity.setValue(0);
      setRenderedTitle("");
      return;
    }

    setRenderedTitle(trimmed);
    opacity.setValue(0);
    translateY.setValue(-12);

    const anim = Animated.sequence([
      Animated.parallel([
        Animated.timing(opacity, {
          toValue: 1,
          duration: 220,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true
        }),
        Animated.timing(translateY, {
          toValue: 0,
          duration: 220,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true
        })
      ]),
      Animated.delay(SHOW_DURATION_MS),
      Animated.timing(opacity, {
        toValue: 0,
        duration: 350,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true
      })
    ]);

    anim.start(({ finished }) => {
      if (finished) setRenderedTitle("");
    });

    return () => {
      anim.stop();
    };
  }, [enabled, visible, trimmed, triggerKey]);

  if (!enabled || !visible || !renderedTitle) return null;

  return (
    <Animated.View
      testID="slide-title-toast"
      pointerEvents="none"
      focusable={false}
      importantForAccessibility="no-hide-descendants"
      style={[styles.container, { opacity, transform: [{ translateY }] }]}
    >
      <View style={styles.accentBar} />
      <Text style={styles.title} numberOfLines={2} ellipsizeMode="tail">
        {renderedTitle}
      </Text>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    top: DimensionHelper.hp("4%"),
    left: DimensionHelper.wp("4%"),
    maxWidth: DimensionHelper.wp("60%"),
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(18, 11, 17, 0.88)",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.borderAccent,
    paddingVertical: DimensionHelper.hp("1.2%"),
    paddingRight: DimensionHelper.wp("2%"),
    paddingLeft: DimensionHelper.wp("1.2%"),
    zIndex: 20
  },
  accentBar: {
    width: 4,
    alignSelf: "stretch",
    backgroundColor: Colors.primary,
    borderRadius: 2,
    marginRight: DimensionHelper.wp("1.2%")
  },
  title: {
    color: Colors.textPrimary,
    fontSize: Typography.bodyLarge,
    fontWeight: "600",
    flexShrink: 1
  }
});
