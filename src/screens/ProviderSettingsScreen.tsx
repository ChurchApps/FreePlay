import React, { useEffect, useState } from "react";
import { Alert, View, Text, TouchableHighlight, BackHandler, Image } from "react-native";
import { useTranslation } from "react-i18next";
import Icon from "react-native-vector-icons/MaterialIcons";
import { SvgUri } from "react-native-svg";
import { DimensionHelper } from "../helpers/DimensionHelper";
import { Styles, CachedData, Colors, Typography, ProviderAuthHelper, ProviderSettingsHelper, ProviderSyncHelper, AnnouncementsHelper } from "../helpers";
import { MenuHeader } from "../components";
import { getProvider, getFreePlayProviders } from "../providers";
import { isLocked } from "../branding";
import { ProviderInfo } from "../interfaces";

type Props = {
  navigateTo(page: string, data?: any): void;
  sidebarState: (state: boolean) => void;
  sidebarExpanded?: boolean;
  providerId: string;
  refreshNav?: () => void;
};

type RowKey = "library" | "autoDownload" | "announcements" | "announcementsUpdate" | "customUpdate" | "disconnect" | "removeCustom";

export const ProviderSettingsScreen = (props: Props) => {
  const { t } = useTranslation();
  const provider = getProvider(props.providerId);
  const providerInfo: ProviderInfo | undefined = getFreePlayProviders().find(p => p.id === props.providerId);
  const customProvider = ProviderSyncHelper.getCustomProvider(props.providerId);

  const [libraryEnabled, setLibraryEnabled] = useState<boolean>(true);
  const [autoDownloadEnabled, setAutoDownloadEnabled] = useState<boolean>(false);
  const [focusedRow, setFocusedRow] = useState<RowKey | null>(null);
  const [announcements, setAnnouncements] = useState(CachedData.announcements?.providerId === props.providerId ? CachedData.announcements : null);
  const [updateStatus, setUpdateStatus] = useState<"checking" | "updated" | "failed" | null>(null);
  const [customUpdateStatus, setCustomUpdateStatus] = useState<"checking" | "updated" | "failed" | null>(null);

  const supportsAutoDownload = !!provider?.getCurrentPlan;

  useEffect(() => {
    let active = true;
    (async () => {
      const lib = await ProviderSettingsHelper.getLibraryEnabled(props.providerId);
      if (!active) return;
      setLibraryEnabled(lib);
      setAutoDownloadEnabled(ProviderSettingsHelper.isAutoDownloadEnabled(props.providerId));
    })();
    const backHandler = BackHandler.addEventListener("hardwareBackPress", handleBack);
    return () => {
      active = false;
      backHandler.remove();
    };
  }, [props.providerId]);

  const handleBack = () => {
    // Locked forks have no picker — bounce back through splash, which routes appropriately.
    props.navigateTo(isLocked ? "splash" : "providers");
    return true;
  };

  const toggleLibrary = async () => {
    const next = !libraryEnabled;
    setLibraryEnabled(next);
    await ProviderSettingsHelper.setLibraryEnabled(props.providerId, next);
    props.refreshNav?.();
  };

  const toggleAutoDownload = async () => {
    const next = !autoDownloadEnabled;
    setAutoDownloadEnabled(next);
    await ProviderSettingsHelper.setAutoDownloadEnabled(props.providerId, next);
  };

  const toggleAnnouncements = async () => {
    if (!announcements) {
      props.navigateTo("contentBrowser", { providerId: props.providerId, folderStack: [], pickAnnouncements: true });
      return;
    }
    setAnnouncements(null);
    await AnnouncementsHelper.clear();
    props.refreshNav?.();
  };

  const checkAnnouncements = async () => {
    if (updateStatus === "checking") return;
    setUpdateStatus("checking");
    const ok = await AnnouncementsHelper.sync();
    if (CachedData.announcements?.providerId === props.providerId) setAnnouncements(CachedData.announcements);
    setUpdateStatus(ok ? "updated" : "failed");
  };

  const checkCustomUpdate = async () => {
    if (customUpdateStatus === "checking") return;
    setCustomUpdateStatus("checking");
    try {
      await ProviderSyncHelper.refreshCustomProvider(props.providerId);
      setCustomUpdateStatus("updated");
    } catch {
      setCustomUpdateStatus("failed");
    }
  };

  const handleRemoveCustom = async () => {
    if (CachedData.announcements?.providerId === props.providerId) await AnnouncementsHelper.clear();
    await ProviderAuthHelper.clearAuth(props.providerId);
    await ProviderAuthHelper.setConnectionState(props.providerId, false);
    await ProviderSettingsHelper.clearSettings(props.providerId);
    if (CachedData.providerId === props.providerId) {
      await ProviderSettingsHelper.setAutoDownloadEnabled(props.providerId, false);
    }
    CachedData.connectedProviders = CachedData.connectedProviders.filter(id => id !== props.providerId);
    CachedData.clearFocusMemory(`contentBrowser_${props.providerId}`);
    if (CachedData.activeProvider === props.providerId) CachedData.activeProvider = null;
    await ProviderSyncHelper.removeCustomProvider(props.providerId);
    props.navigateTo(isLocked ? "splash" : "providers");
  };

  const handleDisconnect = async () => {
    if (CachedData.announcements?.providerId === props.providerId) await AnnouncementsHelper.clear();
    await ProviderAuthHelper.clearAuth(props.providerId);
    await ProviderAuthHelper.setConnectionState(props.providerId, false);
    await ProviderSettingsHelper.clearSettings(props.providerId);
    if (CachedData.providerId === props.providerId) {
      await ProviderSettingsHelper.setAutoDownloadEnabled(props.providerId, false);
    }
    CachedData.connectedProviders = CachedData.connectedProviders.filter(id => id !== props.providerId);
    CachedData.clearFocusMemory(`contentBrowser_${props.providerId}`);
    if (CachedData.activeProvider === props.providerId) CachedData.activeProvider = null;
    // Locked forks: re-route through splash so it lands on the auth screen for the locked provider.
    props.navigateTo(isLocked ? "splash" : "providers");
  };

  const providerName = providerInfo?.name || props.providerId;

  const confirmDisconnect = () => {
    Alert.alert(t("providerSettings.disconnectConfirmTitle", { name: providerName }), t("providerSettings.disconnectConfirmMessage"), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("providerSettings.disconnect"), style: "destructive", onPress: () => { handleDisconnect(); } }
    ]);
  };

  const confirmRemoveCustom = () => {
    Alert.alert(t("addProvider.removeConfirmTitle", { name: providerName }), t("addProvider.removeConfirmMessage"), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("addProvider.remove"), style: "destructive", onPress: () => { handleRemoveCustom(); } }
    ]);
  };

  const renderLogo = () => {
    const logo = providerInfo?.logos?.dark;
    if (!logo) return null;
    const isSvg = logo.toLowerCase().endsWith(".svg");
    return (
      <View style={{ width: DimensionHelper.wp("12%"), height: DimensionHelper.hp("8%"), justifyContent: "center", alignItems: "center", marginRight: DimensionHelper.wp("2%") }}>
        {isSvg
          ? <SvgUri uri={logo} width="100%" height="100%" />
          : <Image source={{ uri: logo }} style={{ width: "100%", height: "100%" }} resizeMode="contain" />}
      </View>
    );
  };

  const renderToggleRow = (key: RowKey, label: string, description: string, value: boolean, onPress: () => void, autoFocus = false, icon?: string) => {
    const isFocused = focusedRow === key;
    return (
      <TouchableHighlight
        testID={`provider-settings-${key}`}
        underlayColor={Colors.focusBackground}
        onPress={onPress}
        onFocus={() => setFocusedRow(key)}
        onBlur={() => setFocusedRow(prev => (prev === key ? null : prev))}
        hasTVPreferredFocus={autoFocus}
        style={{
          flexDirection: "row",
          alignItems: "center",
          padding: DimensionHelper.wp("1.5%"),
          marginBottom: DimensionHelper.hp("1.5%"),
          borderRadius: 8,
          borderWidth: 2,
          borderColor: isFocused ? Colors.primary : Colors.borderAccent,
          backgroundColor: Colors.surface
        }}>
        <View style={{ flexDirection: "row", alignItems: "center", flex: 1 }}>
          <Icon name={icon || (value ? "check-box" : "check-box-outline-blank")} size={DimensionHelper.wp("3%")} color={value ? Colors.primary : Colors.textSubtle} />
          <View style={{ flex: 1, marginLeft: DimensionHelper.wp("1.5%") }}>
            <Text style={{ color: Colors.textPrimary, fontSize: Typography.titleLarge }}>{label}</Text>
            <Text style={{ color: Colors.textSubtle, fontSize: Typography.bodySmall, marginTop: 2 }}>{description}</Text>
          </View>
        </View>
      </TouchableHighlight>
    );
  };

  const renderDisconnectRow = () => {
    const isFocused = focusedRow === "disconnect";
    return (
      <TouchableHighlight
        testID="provider-settings-disconnect"
        underlayColor={Colors.pressedBackground}
        onPress={confirmDisconnect}
        onFocus={() => setFocusedRow("disconnect")}
        onBlur={() => setFocusedRow(prev => (prev === "disconnect" ? null : prev))}
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          padding: DimensionHelper.wp("1.5%"),
          marginTop: DimensionHelper.hp("2%"),
          borderRadius: 8,
          borderWidth: 2,
          borderColor: isFocused ? Colors.primary : Colors.borderAccent,
          backgroundColor: Colors.backgroundCard
        }}>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <Icon name="link-off" size={DimensionHelper.wp("2.5%")} color={Colors.error} />
          <Text style={{ color: Colors.error, fontSize: Typography.titleLarge, marginLeft: DimensionHelper.wp("1%") }}>{t("providerSettings.disconnect")}</Text>
        </View>
      </TouchableHighlight>
    );
  };

  const headerText = providerInfo?.name || t("providerSettings.header");

  return (
    <View style={{ ...Styles.menuScreen }} testID="provider-settings-root">
      <View style={{ flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderBottomColor: Colors.borderAccent, backgroundColor: Colors.surface, paddingHorizontal: DimensionHelper.wp("1%") }}>
        {renderLogo()}
        <View style={{ flex: 1 }}>
          <MenuHeader headerText={headerText} noBorder />
        </View>
      </View>
      <View style={{ ...Styles.menuWrapper, flex: 1, padding: DimensionHelper.wp("2%") }}>
        {renderToggleRow(
          "library",
          t("providerSettings.library.label"),
          t("providerSettings.library.description"),
          libraryEnabled,
          toggleLibrary,
          true
        )}
        {supportsAutoDownload && renderToggleRow(
          "autoDownload",
          t("providerSettings.autoDownload.label"),
          t("providerSettings.autoDownload.description"),
          autoDownloadEnabled,
          toggleAutoDownload
        )}
        {renderToggleRow(
          "announcements",
          t("providerSettings.announcements.label"),
          announcements
            ? t("providerSettings.announcements.selected", { folder: announcements.folder.title, count: announcements.files.length })
            : t("providerSettings.announcements.description"),
          !!announcements,
          toggleAnnouncements
        )}
        {announcements && renderToggleRow(
          "announcementsUpdate",
          t("providerSettings.announcementsUpdate.label"),
          updateStatus
            ? t(`providerSettings.announcementsUpdate.${updateStatus}`, { count: announcements.files.length })
            : t("providerSettings.announcementsUpdate.description"),
          true,
          checkAnnouncements,
          false,
          "refresh"
        )}
        {customProvider && renderToggleRow(
          "customUpdate",
          t("providerSettings.updateCustom.label"),
          customUpdateStatus
            ? t(`providerSettings.updateCustom.${customUpdateStatus}`)
            : customProvider.url,
          true,
          checkCustomUpdate,
          false,
          "refresh"
        )}
        {renderDisconnectRow()}
        {customProvider && (
          <TouchableHighlight
            testID="provider-settings-remove-custom"
            underlayColor={Colors.pressedBackground}
            onPress={confirmRemoveCustom}
            onFocus={() => setFocusedRow("removeCustom")}
            onBlur={() => setFocusedRow(prev => (prev === "removeCustom" ? null : prev))}
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              padding: DimensionHelper.wp("1.5%"),
              marginTop: DimensionHelper.hp("1.5%"),
              borderRadius: 8,
              borderWidth: 2,
              borderColor: focusedRow === "removeCustom" ? Colors.primary : Colors.borderAccent,
              backgroundColor: Colors.backgroundCard
            }}>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <Icon name="delete-outline" size={DimensionHelper.wp("2.5%")} color={Colors.error} />
              <Text style={{ color: Colors.error, fontSize: Typography.titleLarge, marginLeft: DimensionHelper.wp("1%") }}>{t("providerSettings.removeCustom")}</Text>
            </View>
          </TouchableHighlight>
        )}
      </View>
    </View>
  );
};
