import React, { useEffect, useState } from "react";
import { View, Text, TouchableHighlight, BackHandler, Alert, ScrollView } from "react-native";
import { useTranslation } from "react-i18next";
import Icon from "react-native-vector-icons/MaterialIcons";
import { DimensionHelper } from "../helpers/DimensionHelper";
import { Styles, Colors, Typography, ScheduleSync, CachedData, TutorialHelper } from "../helpers";
import { MenuHeader } from "../components";
import { isLocked } from "../branding";

type Props = {
  navigateTo(page: string, data?: any): void;
  sidebarState: (state: boolean) => void;
  sidebarExpanded?: boolean;
};

export const SettingsScreen = (props: Props) => {
  const { t } = useTranslation();
  const [focusedRow, setFocusedRow] = useState<string | null>(null);
  const [showSlideTitles, setShowSlideTitles] = useState<boolean>(!!CachedData.showSlideTitles);
  const [tutorialsReset, setTutorialsReset] = useState<boolean>(false);

  useEffect(() => {
    const backHandler = BackHandler.addEventListener("hardwareBackPress", () => { props.sidebarState(true); return true; });
    return () => backHandler.remove();
  }, []);

  const calendarValue = ScheduleSync.isScheduled()
    ? ScheduleSync.manifest?.screenGroupName || t("settings.calendar.unnamed")
    : t("settings.calendar.notPaired");

  const changeCalendar = () => {
    Alert.alert(t("settings.calendar.changeTitle", { group: calendarValue }), t("settings.calendar.changeMessage"), [
      { text: t("settings.calendar.backToSchedule"), onPress: () => props.navigateTo("scheduledPlayer") },
      { text: t("settings.calendar.unpair"), style: "destructive", onPress: async () => { await ScheduleSync.unpair(); props.navigateTo("providers"); } },
      { text: t("settings.calendar.repair"), onPress: async () => { await ScheduleSync.unpair(); props.navigateTo("schedulePairing"); } }
    ]);
  };

  const toggleSlideTitles = async () => {
    const next = !showSlideTitles;
    setShowSlideTitles(next);
    await CachedData.setShowSlideTitles(next);
  };

  const resetTutorials = async () => {
    await TutorialHelper.reset();
    setTutorialsReset(true);
  };

  const rows: { key: string; icon: string; iconColor?: string; value?: string; page?: string; onPress?: () => void }[] = [
    { key: "calendar", icon: "calendar-month", value: calendarValue, page: "schedulePairing", onPress: ScheduleSync.isScheduled() ? changeCalendar : undefined },
    { key: "downloads", icon: "file-download" },
    // Locked forks have a single fixed provider, so there is no picker to open
    ...(isLocked ? [] : [{ key: "providers", icon: "extension" }]),
    {
      key: "slideTitles",
      icon: showSlideTitles ? "check-box" : "check-box-outline-blank",
      iconColor: showSlideTitles ? Colors.primary : Colors.textSubtle,
      value: showSlideTitles ? t("common.on") : t("common.off"),
      onPress: toggleSlideTitles
    },
    {
      key: "tutorials",
      icon: "help-outline",
      value: tutorialsReset ? t("settings.tutorials.resetDone") : undefined,
      onPress: resetTutorials
    }
  ];

  return (
    <View style={{ ...Styles.menuScreen }} testID="settings-root">
      <MenuHeader headerText={t("nav.settings")} />
      <ScrollView style={{ ...Styles.menuWrapper, flex: 90 }} contentContainerStyle={{ padding: DimensionHelper.wp("2%") }}>
        {rows.map((row, index) => (
          <TouchableHighlight
            key={row.key}
            testID={`settings-${row.key}`}
            underlayColor={Colors.focusBackground}
            onPress={() => (row.onPress ? row.onPress() : props.navigateTo(row.page || row.key))}
            onFocus={() => setFocusedRow(row.key)}
            onBlur={() => setFocusedRow(prev => (prev === row.key ? null : prev))}
            hasTVPreferredFocus={!props.sidebarExpanded && index === 0}
            style={{
              padding: DimensionHelper.wp("1.2%"),
              marginBottom: DimensionHelper.hp("1.2%"),
              borderRadius: 8,
              borderWidth: 2,
              borderColor: focusedRow === row.key ? Colors.primary : Colors.borderAccent,
              backgroundColor: Colors.surface
            }}>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <Icon name={row.icon} size={DimensionHelper.wp("3%")} color={row.iconColor || Colors.textSubtle} />
              <View style={{ flex: 1, marginLeft: DimensionHelper.wp("1.5%") }}>
                <Text style={{ color: Colors.textPrimary, fontSize: Typography.titleLarge }}>{t(`settings.${row.key}.label`)}</Text>
                <Text style={{ color: Colors.textSubtle, fontSize: Typography.bodySmall, marginTop: 2 }}>{t(`settings.${row.key}.description`)}</Text>
              </View>
              {row.value && <Text style={{ color: Colors.textSubtle, fontSize: Typography.labelMedium, marginLeft: DimensionHelper.wp("1.5%") }}>{row.value}</Text>}
            </View>
          </TouchableHighlight>
        ))}
      </ScrollView>
    </View>
  );
};
