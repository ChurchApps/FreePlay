import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableHighlight,
  View
} from "react-native";
import { useTranslation } from "react-i18next";
import Icon from "react-native-vector-icons/MaterialIcons";
import { DimensionHelper } from "../helpers/DimensionHelper";
import {
  AnnouncementsHelper,
  CachedData,
  Colors,
  PlanSync,
  ProviderAuthHelper,
  ProviderSettingsHelper,
  ProviderSyncHelper,
  Styles,
  Typography
} from "../helpers";
import type { SavedCustomProvider } from "../helpers/ProviderSyncHelper";
import { MenuHeader } from "../components";
import { getProvider } from "../providers";

type Props = {
  navigateTo(page: string, data?: any): void;
  sidebarState(state: boolean): void;
  sidebarExpanded?: boolean;
};

export const AddProviderScreen = (props: Props) => {
  const { t } = useTranslation();
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [customProviders, setCustomProviders] = useState<SavedCustomProvider[]>(() => ProviderSyncHelper.getCustomProviders());

  const handleBack = () => {
    props.navigateTo("providers");
    return true;
  };

  useEffect(() => {
    setCustomProviders(ProviderSyncHelper.getCustomProviders());
    const backHandler = BackHandler.addEventListener("hardwareBackPress", handleBack);
    return () => backHandler.remove();
  }, []);

  const openNewProvider = async (providerId: string) => {
    const provider = getProvider(providerId);
    if (!provider) {
      props.navigateTo("providers");
      return;
    }

    if (!provider.requiresAuth) {
      await ProviderAuthHelper.setConnectionState(providerId, true);
      await ProviderSettingsHelper.setLibraryEnabled(providerId, true);
      if (!CachedData.connectedProviders.includes(providerId)) {
        CachedData.connectedProviders.push(providerId);
      }
      CachedData.activeProvider = providerId;
      if (!CachedData.providerId && provider.getCurrentPlan) {
        CachedData.providerId = providerId;
        await CachedData.setAsyncStorage("providerId", providerId);
        PlanSync.syncCurrentPlan();
      }
      props.navigateTo("contentBrowser", { providerId, folderStack: [] });
    } else if (provider.authTypes.includes("device_flow")) {
      props.navigateTo("providerDeviceAuth", { providerId });
    } else if (provider.authTypes.includes("form_login")) {
      props.navigateTo("providerFormLogin", { providerId });
    } else if (provider.authTypes.includes("oauth_pkce")) {
      props.navigateTo("providerOAuth", { providerId });
    } else if (provider.authTypes.includes("network_discovery")) {
      props.navigateTo("providerDiscovery", { providerId });
    } else {
      props.navigateTo("providers");
    }
  };

  const handleAdd = async () => {
    if (loading) return;
    setError(null);
    const address = url.trim();
    if (!address) { setError(t("addProvider.urlRequired")); return; }
    if (!/^https:\/\/[^\s/]+\.\S+$/i.test(address)) { setError(t("addProvider.urlInvalid")); return; }
    setLoading(true);
    try {
      const saved = await ProviderSyncHelper.addCustomProvider(url);
      setCustomProviders(ProviderSyncHelper.getCustomProviders());
      setUrl("");
      await openNewProvider(saved.id);
    } catch (err) {
      const message = err instanceof Error ? err.message : t("addProvider.loadFailed");
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  const handleRemove = (entry: SavedCustomProvider) => {
    Alert.alert(
      t("addProvider.removeConfirmTitle", { name: entry.name }),
      t("addProvider.removeConfirmMessage"),
      [
        { text: t("addProvider.cancel"), style: "cancel" },
        {
          text: t("addProvider.remove"),
          style: "destructive",
          onPress: async () => {
            if (CachedData.announcements?.providerId === entry.id) await AnnouncementsHelper.clear();
            await ProviderAuthHelper.clearAuth(entry.id);
            await ProviderAuthHelper.setConnectionState(entry.id, false);
            await ProviderSettingsHelper.clearSettings(entry.id);
            CachedData.connectedProviders = CachedData.connectedProviders.filter(id => id !== entry.id);
            CachedData.clearFocusMemory(`contentBrowser_${entry.id}`);
            if (CachedData.activeProvider === entry.id) CachedData.activeProvider = null;
            await ProviderSyncHelper.removeCustomProvider(entry.id);
            setCustomProviders(ProviderSyncHelper.getCustomProviders());
          }
        }
      ]
    );
  };

  return (
    <View style={{ ...Styles.menuScreen }} testID="add-provider-root">
      <MenuHeader headerText={t("addProvider.header")} />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1, width: "100%" }}>
        <ScrollView
          contentContainerStyle={{
            padding: DimensionHelper.wp("3%"),
            alignItems: "center"
          }}
          keyboardShouldPersistTaps="handled">
          <View style={{ width: "100%", maxWidth: 680 }}>
            <Text
              style={{
                color: Colors.textPrimary,
                fontSize: Typography.titleLarge,
                marginBottom: DimensionHelper.hp("1%")
              }}>
              {t("addProvider.title")}
            </Text>
            <Text
              style={{
                color: Colors.textSubtle,
                fontSize: Typography.bodySmall,
                marginBottom: DimensionHelper.hp("2.5%")
              }}>
              {t("addProvider.description")}
            </Text>

            {error && (
              <View
                testID="add-provider-error"
                style={{
                  backgroundColor: "rgba(233, 30, 99, 0.14)",
                  borderWidth: 1,
                  borderColor: Colors.error,
                  borderRadius: 8,
                  padding: DimensionHelper.hp("1.5%"),
                  marginBottom: DimensionHelper.hp("2%")
                }}>
                <Text style={{ color: "#ff8a80", fontSize: Typography.bodySmall }}>
                  {error}
                </Text>
              </View>
            )}

            <Text
              style={{
                color: Colors.textSubtle,
                fontSize: Typography.labelMedium,
                marginBottom: DimensionHelper.hp("0.8%")
              }}>
              {t("addProvider.urlLabel")}
            </Text>
            <TextInput
              testID="add-provider-url-input"
              value={url}
              onChangeText={(val) => { setUrl(val); if (error) setError(null); }}
              placeholder={t("addProvider.urlPlaceholder")}
              placeholderTextColor="rgba(255, 255, 255, 0.3)"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              returnKeyType="go"
              editable={!loading}
              onSubmitEditing={handleAdd}
              style={{
                backgroundColor: Colors.inputBackground,
                borderWidth: 2,
                borderColor: focusedKey === "input" ? Colors.primary : Colors.borderAccent,
                borderRadius: 8,
                padding: DimensionHelper.hp("1.6%"),
                color: Colors.textPrimary,
                fontSize: Typography.bodyMedium,
                marginBottom: DimensionHelper.hp("2.5%")
              }}
              onFocus={() => setFocusedKey("input")}
              onBlur={() => setFocusedKey(prev => (prev === "input" ? null : prev))}
            />

            <View style={{ flexDirection: "row", gap: DimensionHelper.wp("1.5%") }}>
              <TouchableHighlight
                testID="add-provider-submit"
                underlayColor={Colors.primaryDark}
                disabled={loading}
                onPress={handleAdd}
                onFocus={() => setFocusedKey("submit")}
                onBlur={() => setFocusedKey(prev => (prev === "submit" ? null : prev))}
                hasTVPreferredFocus={!props.sidebarExpanded}
                style={{
                  flex: 1,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: Colors.primary,
                  borderRadius: 8,
                  borderWidth: 2,
                  borderColor: focusedKey === "submit" ? "#ffffff" : Colors.primary,
                  paddingVertical: DimensionHelper.hp("1.8%")
                }}>
                <View style={{ flexDirection: "row", alignItems: "center" }}>
                  {loading
                    ? <ActivityIndicator size="small" color="#ffffff" />
                    : <Icon name="add-circle-outline" size={DimensionHelper.wp("2.2%")} color="#ffffff" />}
                  <Text
                    style={{
                      color: "#ffffff",
                      fontSize: Typography.bodyLarge,
                      fontWeight: "600",
                      marginLeft: 8
                    }}>
                    {loading ? t("addProvider.adding") : t("addProvider.submit")}
                  </Text>
                </View>
              </TouchableHighlight>

              <TouchableHighlight
                testID="add-provider-cancel"
                underlayColor={Colors.pressedBackground}
                onPress={handleBack}
                onFocus={() => setFocusedKey("cancel")}
                onBlur={() => setFocusedKey(prev => (prev === "cancel" ? null : prev))}
                style={{
                  paddingHorizontal: DimensionHelper.wp("3%"),
                  paddingVertical: DimensionHelper.hp("1.8%"),
                  borderRadius: 8,
                  borderWidth: 2,
                  borderColor: focusedKey === "cancel" ? Colors.primary : Colors.borderAccent,
                  backgroundColor: Colors.surface,
                  justifyContent: "center",
                  alignItems: "center"
                }}>
                <Text style={{ color: Colors.textPrimary, fontSize: Typography.bodyLarge }}>
                  {t("addProvider.cancel")}
                </Text>
              </TouchableHighlight>
            </View>

            {customProviders.length > 0 && (
              <View style={{ marginTop: DimensionHelper.hp("4%") }}>
                <Text
                  style={{
                    color: Colors.textSubtle,
                    fontSize: Typography.labelMedium,
                    marginBottom: DimensionHelper.hp("1.2%"),
                    letterSpacing: 0.8
                  }}>
                  {t("addProvider.savedHeading").toUpperCase()}
                </Text>
                {customProviders.map(entry => {
                  const key = `remove-${entry.id}`;
                  const isFocused = focusedKey === key;
                  return (
                    <View
                      key={entry.id}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        padding: DimensionHelper.wp("1.5%"),
                        marginBottom: DimensionHelper.hp("1%"),
                        borderRadius: 8,
                        borderWidth: 1,
                        borderColor: Colors.borderAccent,
                        backgroundColor: Colors.surface
                      }}>
                      <View style={{ flex: 1, marginRight: DimensionHelper.wp("1.5%") }}>
                        <Text style={{ color: Colors.textPrimary, fontSize: Typography.bodyLarge }}>
                          {entry.name}
                        </Text>
                        <Text
                          style={{ color: Colors.textDimmed, fontSize: Typography.labelSmall, marginTop: 2 }}
                          numberOfLines={1}
                          ellipsizeMode="middle">
                          {entry.url}
                        </Text>
                      </View>
                      <TouchableHighlight
                        testID={`remove-custom-provider-${entry.id}`}
                        underlayColor={Colors.pressedBackground}
                        onPress={() => handleRemove(entry)}
                        onFocus={() => setFocusedKey(key)}
                        onBlur={() => setFocusedKey(prev => (prev === key ? null : prev))}
                        style={{
                          paddingVertical: DimensionHelper.hp("1%"),
                          paddingHorizontal: DimensionHelper.wp("1.5%"),
                          borderRadius: 6,
                          borderWidth: 2,
                          borderColor: isFocused ? Colors.primary : Colors.borderAccent,
                          backgroundColor: Colors.backgroundCard
                        }}>
                        <Text style={{ color: Colors.error, fontSize: Typography.labelMedium }}>
                          {t("addProvider.remove")}
                        </Text>
                      </TouchableHighlight>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
};
