import React, { useEffect } from "react";
import {
  View,
  FlatList,
  TouchableHighlight,
  BackHandler,
  Text,
  Alert,
  Image
} from "react-native";
import { useTranslation } from "react-i18next";
import Icon from "react-native-vector-icons/MaterialIcons";
import LinearGradient from "react-native-linear-gradient";
import { SvgUri } from "react-native-svg";
import { DimensionHelper } from "../helpers/DimensionHelper";
import { Styles, CachedData, ProviderAuthHelper, ProviderSettingsHelper, ProviderSyncHelper, Colors, Typography, PlanSync, ScheduleSync } from "../helpers";
import { MenuHeader, SkeletonCard, SectionTutorial } from "../components";
import { getProvider, getFreePlayProviders, onProvidersChanged } from "../providers";
import { isLocked } from "../branding";
import { ProviderInfo } from "../interfaces";

const ADD_PROVIDER_CARD_ID = "__add_provider__";
type GridItem = ProviderInfo | { id: typeof ADD_PROVIDER_CARD_ID; isAddCard: true };

type Props = {
  navigateTo(page: string, data?: any): void;
  sidebarState: (state: boolean) => void;
  sidebarExpanded?: boolean;
};

export const ProvidersScreen = (props: Props) => {
  const { t } = useTranslation();
  const [connectedProviders, setConnectedProviders] = React.useState<string[]>([]);
  const [providers, setProviders] = React.useState<ProviderInfo[]>([]);
  const [focusedItemId, setFocusedItemId] = React.useState<string | null>(null);
  const initialFocusSet = React.useRef(false);
  const focusedIndexRef = React.useRef<number>(0);
  const screenKey = "providers";

  const styles: any = {
    list: {
      flex: 1,
      marginHorizontal: "auto",
      width: "100%"
    },
    item: {
      flex: 1,
      maxWidth: "33%",
      alignItems: "center",
      padding: 7,
      borderRadius: 10
    }
  };

  const loadProviders = () => {
    const availableProviders = getFreePlayProviders();
    setProviders(availableProviders);
  };

  const checkConnections = async () => {
    const connected: string[] = [];
    const availableProviders = getFreePlayProviders();
    for (const providerInfo of availableProviders) {
      if (providerInfo.implemented) {
        const isConnected = await ProviderAuthHelper.isConnected(providerInfo.id);
        if (isConnected) {
          connected.push(providerInfo.id);
        }
      }
    }
    setConnectedProviders(connected);
  };

  const connectAndNavigate = async (providerId: string) => {
    await ProviderAuthHelper.setConnectionState(providerId, true);
    await ProviderSettingsHelper.setLibraryEnabled(providerId, true);
    if (!CachedData.connectedProviders.includes(providerId)) {
      CachedData.connectedProviders.push(providerId);
    }
    CachedData.activeProvider = providerId;
    await maybeAutoPairSchedule(providerId);
    props.navigateTo("contentBrowser", { providerId, folderStack: [] });
  };

  // If the connected provider can serve a current plan and the device isn't paired
  // through any other flow, adopt this provider so "Today's Plan" works immediately.
  const maybeAutoPairSchedule = async (providerId: string) => {
    if (CachedData.providerId) return;
    const provider = getProvider(providerId);
    if (!provider?.getCurrentPlan) return;
    CachedData.providerId = providerId;
    await CachedData.setAsyncStorage("providerId", providerId);
    PlanSync.syncCurrentPlan();
  };

  const handleSelectProvider = async (providerInfo: ProviderInfo) => {
    if (!providerInfo.implemented) {
      Alert.alert(t("providers.comingSoonAlert.title"), t("providers.comingSoonAlert.message", { name: providerInfo.name }));
      return;
    }

    const isConnected = connectedProviders.includes(providerInfo.id);

    if (isConnected) {
      props.navigateTo("providerSettings", { providerId: providerInfo.id });
      return;
    }

    const provider = getProvider(providerInfo.id);
    if (!provider) {
      Alert.alert(t("providers.errorAlert.title"), t("providers.errorAlert.providerNotFound", { name: providerInfo.name }));
      return;
    }

    // Provider-agnostic auth handling based on interface properties
    if (!provider.requiresAuth) {
      await connectAndNavigate(providerInfo.id);
    } else if (provider.authTypes.includes("device_flow")) {
      props.navigateTo("providerDeviceAuth", { providerId: providerInfo.id });
    } else if (provider.authTypes.includes("form_login")) {
      props.navigateTo("providerFormLogin", { providerId: providerInfo.id });
    } else if (provider.authTypes.includes("oauth_pkce")) {
      props.navigateTo("providerOAuth", { providerId: providerInfo.id });
    } else if (provider.authTypes.includes("network_discovery")) {
      props.navigateTo("providerDiscovery", { providerId: providerInfo.id });
    } else {
      Alert.alert(t("providers.notSupported.title"), t("providers.notSupported.message", { name: providerInfo.name }));
    }
  };

  const getProviderCard = (data: { item: GridItem; index: number }) => {
    const savedIndex = CachedData.lastFocusedIndex[screenKey];
    const shouldFocus = !props.sidebarExpanded && !initialFocusSet.current
      && (savedIndex !== undefined ? data.index === savedIndex : data.index === 0);

    if ("isAddCard" in data.item) {
      const isFocused = focusedItemId === ADD_PROVIDER_CARD_ID;
      return (
        <TouchableHighlight
          testID={`providers-card-add-custom${isFocused ? "-focused" : ""}`}
          style={{
            ...styles.item,
            ...(isFocused ? { transform: [{ scale: 1.03 }] } : {})
          }}
          underlayColor={Colors.pressedBackground}
          onPress={() => { CachedData.lastFocusedIndex[screenKey] = data.index; props.navigateTo("addProvider"); }}
          onFocus={() => { initialFocusSet.current = true; focusedIndexRef.current = data.index; setFocusedItemId(ADD_PROVIDER_CARD_ID); }}
          onBlur={() => { setFocusedItemId(prev => prev === ADD_PROVIDER_CARD_ID ? null : prev); }}
          hasTVPreferredFocus={shouldFocus}>
          <View style={{ width: "100%" }}>
            <LinearGradient
              colors={["#261926", "#160e16"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={{
                height: DimensionHelper.hp("28%"),
                width: "100%",
                borderRadius: 8,
                justifyContent: "center",
                alignItems: "center",
                borderWidth: 2,
                borderStyle: "dashed",
                borderColor: isFocused ? Colors.primary : Colors.borderAccent
              }}>
              <View
                style={{
                  backgroundColor: "rgba(233, 30, 99, 0.14)",
                  borderRadius: 40,
                  padding: DimensionHelper.wp("1.8%"),
                  marginBottom: DimensionHelper.hp("1%")
                }}>
                <Icon
                  name="add"
                  size={DimensionHelper.wp("4.5%")}
                  color={Colors.primary}
                />
              </View>
              <Text
                style={{
                  color: Colors.textPrimary,
                  fontSize: DimensionHelper.wp("1.5%"),
                  textAlign: "center",
                  paddingHorizontal: 12
                }}
                numberOfLines={2}>
                {t("providers.addProvider")}
              </Text>
              <Text
                style={{
                  color: Colors.textDimmed,
                  fontSize: Typography.labelSmall,
                  marginTop: DimensionHelper.hp("0.5%")
                }}>
                {t("providers.addProviderSub")}
              </Text>
            </LinearGradient>
          </View>
        </TouchableHighlight>
      );
    }

    const providerInfo = data.item;
    const isConnected = connectedProviders.includes(providerInfo.id);
    const isCustom = ProviderSyncHelper.isCustomProvider(providerInfo.id);
    const logo = providerInfo.logos?.dark;
    const isFocused = focusedItemId === providerInfo.id;

    return (
      <TouchableHighlight
        testID={`providers-card-${providerInfo.id}${isFocused ? "-focused" : ""}`}
        style={{
          ...styles.item,
          ...(isFocused ? { transform: [{ scale: 1.03 }] } : {})
        }}
        underlayColor={Colors.pressedBackground}
        onPress={() => { CachedData.lastFocusedIndex[screenKey] = data.index; handleSelectProvider(providerInfo); }}
        onFocus={() => { initialFocusSet.current = true; focusedIndexRef.current = data.index; setFocusedItemId(providerInfo.id); }}
        onBlur={() => { setFocusedItemId(prev => prev === providerInfo.id ? null : prev); }}
        hasTVPreferredFocus={shouldFocus}>
        <View style={{ width: "100%" }}>
          <LinearGradient
            colors={providerInfo.implemented ? ["#2d1f2d", "#1a1118"] : ["#2a2a2a", "#1a1a1a"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{
              height: DimensionHelper.hp("28%"),
              width: "100%",
              borderRadius: 8,
              justifyContent: "center",
              alignItems: "center",
              borderWidth: 2,
              borderColor: isFocused ? Colors.primary : (providerInfo.implemented ? Colors.borderAccent : "rgba(100,100,100,0.15)")
            }}>
            {logo ? (
              <View
                style={{
                  width: "80%",
                  height: DimensionHelper.hp("12%"),
                  marginBottom: DimensionHelper.hp("1%"),
                  justifyContent: "center",
                  alignItems: "center",
                  opacity: providerInfo.implemented ? 1 : 0.5
                }}>
                {logo.toLowerCase().endsWith(".svg") ? (
                  <SvgUri
                    uri={logo}
                    width="100%"
                    height="100%"
                  />
                ) : (
                  <Image
                    source={{ uri: logo }}
                    style={{
                      width: "100%",
                      height: "100%"
                    }}
                    resizeMode="contain"
                  />
                )}
              </View>
            ) : (
              <View
                style={{
                  backgroundColor: "rgba(255,255,255,0.08)",
                  borderRadius: 40,
                  padding: DimensionHelper.wp("2%"),
                  marginBottom: DimensionHelper.hp("1%")
                }}>
                <Icon
                  name="extension"
                  size={DimensionHelper.wp("5%")}
                  color={providerInfo.implemented ? Colors.textSubtle : Colors.textDimmed}
                />
              </View>
            )}
            <Text
              style={{
                color: providerInfo.implemented ? Colors.textPrimary : Colors.textDimmed,
                fontSize: DimensionHelper.wp("1.5%"),
                textAlign: "center",
                paddingHorizontal: 12,
                textShadowColor: "rgba(0,0,0,0.3)",
                textShadowOffset: { width: 0, height: 1 },
                textShadowRadius: 2
              }}
              numberOfLines={2}
              ellipsizeMode="tail">
              {providerInfo.name}
            </Text>
            {isConnected && (
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  marginTop: DimensionHelper.hp("1%")
                }}>
                <Icon
                  name="check-circle"
                  size={DimensionHelper.wp("1.2%")}
                  color={Colors.success}
                />
                <Text
                  style={{
                    color: Colors.success,
                    fontSize: Typography.labelSmall,
                    marginLeft: 4
                  }}>
                  {t("common.connected")}
                </Text>
              </View>
            )}
            {!isConnected && isCustom && (
              <Text
                style={{
                  color: Colors.primaryLight,
                  fontSize: Typography.labelSmall,
                  marginTop: DimensionHelper.hp("0.5%")
                }}>
                {t("providers.custom")}
              </Text>
            )}
            {!providerInfo.implemented && (
              <Text
                style={{
                  color: Colors.textDimmed,
                  fontSize: Typography.labelSmall,
                  marginTop: DimensionHelper.hp("0.5%")
                }}>
                {t("common.comingSoon")}
              </Text>
            )}
          </LinearGradient>
        </View>
      </TouchableHighlight>
    );
  };

  const getCards = () => {
    if (providers.length === 0) {
      const skeletonData = Array.from({ length: 6 }, (_, i) => ({ id: `skeleton-${i}` }));
      return (
        <View style={styles.list}>
          <FlatList
            data={skeletonData}
            numColumns={3}
            keyExtractor={item => item.id}
            renderItem={() => (
              <View style={{ ...styles.item, padding: 7 }}>
                <SkeletonCard width="100%" height={DimensionHelper.hp("28%")} />
              </View>
            )}
          />
        </View>
      );
    }

    const gridItems: GridItem[] = isLocked
      ? providers
      : [...providers, { id: ADD_PROVIDER_CARD_ID, isAddCard: true }];
    const savedIndex = CachedData.savedFocusIndex(screenKey, gridItems.length);
    const initialRow = savedIndex !== undefined ? Math.floor(savedIndex / 3) : undefined;

    return (
      <View style={styles.list}>
        <FlatList
          data={gridItems}
          numColumns={3}
          renderItem={getProviderCard}
          keyExtractor={item => item.id}
          extraData={[connectedProviders, focusedItemId, providers]}
          initialScrollIndex={initialRow}
          getItemLayout={(_data, idx) => ({
            length: DimensionHelper.hp("35%"),
            offset: DimensionHelper.hp("35%") * idx,
            index: idx
          })}
        />
      </View>
    );
  };

  const handleBack = () => {
    props.navigateTo(ScheduleSync.isScheduled() ? "scheduledPlayer" : "settings");
    return true;
  };

  const init = () => {
    initialFocusSet.current = false;
    loadProviders();
    checkConnections();
    const unsubscribe = onProvidersChanged(() => {
      loadProviders();
      checkConnections();
    });
    const backHandler = BackHandler.addEventListener("hardwareBackPress", handleBack);
    return () => {
      unsubscribe();
      backHandler.remove();
    };
  };

  useEffect(init, []);

  const pkg = require("../../package.json");

  return (
    <View style={{ ...Styles.menuScreen }} testID="providers-root">
      <View style={{ flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderBottomColor: Colors.borderAccent, backgroundColor: Colors.surface }}>
        <View style={{ flex: 1 }}>
          <MenuHeader headerText={t("providers.header")} noBorder />
        </View>
        <Text style={{ color: Colors.textDimmed, fontSize: Typography.labelSmall, paddingRight: DimensionHelper.wp("2%") }}>
          v{pkg.version}
        </Text>
      </View>
      <View style={{ ...Styles.menuWrapper, flex: 90 }}>{getCards()}</View>
      <SectionTutorial section="providers" visible={!props.sidebarExpanded} />
    </View>
  );
};
