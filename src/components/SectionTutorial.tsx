import React, { useEffect, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import Icon from "react-native-vector-icons/MaterialIcons";
import { Colors, Typography } from "../helpers/Styles";
import { DimensionHelper } from "../helpers/DimensionHelper";
import { TutorialHelper, type TutorialSection } from "../helpers/TutorialHelper";

const DEFAULT_DURATION_MS = 9000;

type HintSpec = {
  icon: string;
  keyI18n: string;
  labelI18n: string;
};

const SECTION_HINTS: Record<TutorialSection, { titleI18n: string; hints: HintSpec[] }> = {
  player: {
    titleI18n: "tutorial.player.title",
    hints: [
      { icon: "swap-horiz", keyI18n: "tutorial.keys.leftRight", labelI18n: "tutorial.player.prevNext" },
      { icon: "play-arrow", keyI18n: "tutorial.keys.playPauseOk", labelI18n: "tutorial.player.playPause" },
      { icon: "arrow-upward", keyI18n: "tutorial.keys.up", labelI18n: "tutorial.player.allSlides" },
      { icon: "fast-forward", keyI18n: "tutorial.keys.rwFf", labelI18n: "tutorial.player.seek" },
      { icon: "arrow-back", keyI18n: "tutorial.keys.back", labelI18n: "tutorial.player.exit" }
    ]
  },
  scheduledPlayer: {
    titleI18n: "tutorial.scheduledPlayer.title",
    hints: [
      { icon: "play-arrow", keyI18n: "tutorial.keys.playPauseOk", labelI18n: "tutorial.scheduledPlayer.playPause" },
      { icon: "swap-horiz", keyI18n: "tutorial.keys.leftRight", labelI18n: "tutorial.scheduledPlayer.prevNext" },
      { icon: "arrow-upward", keyI18n: "tutorial.keys.up", labelI18n: "tutorial.scheduledPlayer.allItems" },
      { icon: "menu", keyI18n: "tutorial.keys.back", labelI18n: "tutorial.scheduledPlayer.menu" }
    ]
  },
  contentBrowser: {
    titleI18n: "tutorial.contentBrowser.title",
    hints: [
      { icon: "open-with", keyI18n: "tutorial.keys.arrows", labelI18n: "tutorial.contentBrowser.navigate" },
      { icon: "check-circle-outline", keyI18n: "tutorial.keys.ok", labelI18n: "tutorial.contentBrowser.open" },
      { icon: "arrow-back", keyI18n: "tutorial.keys.back", labelI18n: "tutorial.contentBrowser.back" }
    ]
  },
  providers: {
    titleI18n: "tutorial.providers.title",
    hints: [
      { icon: "open-with", keyI18n: "tutorial.keys.arrows", labelI18n: "tutorial.providers.navigate" },
      { icon: "check-circle-outline", keyI18n: "tutorial.keys.ok", labelI18n: "tutorial.providers.connect" },
      { icon: "menu", keyI18n: "tutorial.keys.left", labelI18n: "tutorial.providers.sidebar" }
    ]
  },
  downloads: {
    titleI18n: "tutorial.downloads.title",
    hints: [
      { icon: "play-arrow", keyI18n: "tutorial.keys.ok", labelI18n: "tutorial.downloads.play" },
      { icon: "delete-outline", keyI18n: "tutorial.keys.holdOk", labelI18n: "tutorial.downloads.delete" },
      { icon: "arrow-back", keyI18n: "tutorial.keys.back", labelI18n: "tutorial.downloads.back" }
    ]
  }
};

type Props = {
  section: TutorialSection;
  visible?: boolean;
  durationMs?: number;
};

export const SectionTutorial = ({ section, visible = true, durationMs = DEFAULT_DURATION_MS }: Props) => {
  const { t } = useTranslation();
  const [showing, setShowing] = useState(false);
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(18)).current;
  const progress = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!visible) {
      opacity.stopAnimation();
      translateY.stopAnimation();
      progress.stopAnimation();
      opacity.setValue(0);
      setShowing(false);
      return;
    }

    let active = true;
    let anim: Animated.CompositeAnimation | null = null;
    let hideTimer: ReturnType<typeof setTimeout> | null = null;

    TutorialHelper.shouldShow(section).then((should) => {
      if (!active || !should) return;
      TutorialHelper.markSeen(section);
      setShowing(true);
      opacity.setValue(0);
      translateY.setValue(18);
      progress.setValue(1);

      anim = Animated.sequence([
        Animated.parallel([
          Animated.timing(opacity, {
            toValue: 1,
            duration: 260,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true
          }),
          Animated.timing(translateY, {
            toValue: 0,
            duration: 260,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true
          })
        ]),
        Animated.timing(progress, {
          toValue: 0,
          duration: durationMs,
          easing: Easing.linear,
          useNativeDriver: true
        }),
        Animated.timing(opacity, {
          toValue: 0,
          duration: 380,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true
        })
      ]);

      anim.start(({ finished }) => {
        if (active && finished) setShowing(false);
      });

      // Failsafe in case a native animation callback is interrupted during a screen transition.
      hideTimer = setTimeout(() => {
        if (active) setShowing(false);
      }, durationMs + 700);
    });

    return () => {
      active = false;
      anim?.stop();
      if (hideTimer) clearTimeout(hideTimer);
      setShowing(false);
    };
  }, [section, visible, durationMs]);

  if (!showing || !visible) return null;

  const config = SECTION_HINTS[section];

  return (
    <View
      style={styles.wrapper}
      pointerEvents="none"
      focusable={false}
      importantForAccessibility="no-hide-descendants"
      testID={`section-tutorial-${section}`}
    >
      <Animated.View style={[styles.card, { opacity, transform: [{ translateY }] }]}>
        <View style={styles.header}>
          <View style={styles.titleRow}>
            <Icon name="help-outline" size={DimensionHelper.wp("1.8%")} color={Colors.primary} />
            <Text style={styles.title}>{t(config.titleI18n)}</Text>
          </View>
          <Text style={styles.badge}>{t("tutorial.badge")}</Text>
        </View>

        <View style={styles.hintsRow}>
          {config.hints.map((hint, idx) => (
            <View key={idx} style={styles.hintItem}>
              <View style={styles.keycap}>
                <Icon name={hint.icon} size={DimensionHelper.wp("1.4%")} color={Colors.primary} />
                <Text style={styles.keyText}>{t(hint.keyI18n)}</Text>
              </View>
              <Text style={styles.labelText}>{t(hint.labelI18n)}</Text>
            </View>
          ))}
        </View>

        <View style={styles.progressTrack}>
          <Animated.View style={[styles.progressFill, { transform: [{ scaleX: progress }] }]} />
        </View>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    position: "absolute",
    bottom: DimensionHelper.hp("4%"),
    left: DimensionHelper.wp("4%"),
    right: DimensionHelper.wp("4%"),
    alignItems: "center",
    zIndex: 25
  },
  card: {
    maxWidth: DimensionHelper.wp("84%"),
    backgroundColor: "rgba(18, 11, 17, 0.92)",
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Colors.primary,
    paddingTop: DimensionHelper.hp("1.6%"),
    paddingHorizontal: DimensionHelper.wp("2.2%"),
    paddingBottom: DimensionHelper.hp("1.4%"),
    overflow: "hidden"
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: DimensionHelper.hp("1.2%")
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center"
  },
  title: {
    color: Colors.textPrimary,
    fontSize: Typography.bodySmall,
    fontWeight: "700",
    marginLeft: DimensionHelper.wp("0.7%")
  },
  badge: {
    color: Colors.textDimmed,
    fontSize: Typography.labelSmall,
    marginLeft: DimensionHelper.wp("2%")
  },
  hintsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "center"
  },
  hintItem: {
    flexDirection: "row",
    alignItems: "center",
    marginRight: DimensionHelper.wp("1.8%"),
    marginBottom: DimensionHelper.hp("0.8%")
  },
  keycap: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(255, 255, 255, 0.1)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.18)",
    borderRadius: 6,
    paddingVertical: DimensionHelper.hp("0.4%"),
    paddingHorizontal: DimensionHelper.wp("0.8%"),
    marginRight: DimensionHelper.wp("0.6%")
  },
  keyText: {
    color: Colors.textPrimary,
    fontSize: Typography.labelSmall,
    fontWeight: "700",
    marginLeft: DimensionHelper.wp("0.4%")
  },
  labelText: {
    color: Colors.textSubtle,
    fontSize: Typography.labelMedium
  },
  progressTrack: {
    height: 3,
    backgroundColor: "rgba(255, 255, 255, 0.1)",
    borderRadius: 2,
    marginTop: DimensionHelper.hp("0.8%"),
    overflow: "hidden"
  },
  progressFill: {
    width: "100%",
    height: "100%",
    backgroundColor: Colors.primary
  }
});
