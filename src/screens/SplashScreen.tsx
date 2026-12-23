//import AsyncStorage from "@react-native-community/async-storage";
import React, { useRef, useEffect, useState } from "react";
import { View, Text, Animated, Easing } from "react-native";
import { useTranslation } from "react-i18next";
import { ApiHelper, CachedData, DeviceHeartbeat, DeviceHelper, Styles, Colors, Typography, PlanSync, ScheduleSync, TutorialHelper, Utilities } from "../helpers";
import { AppUpdater } from "../helpers/AppUpdater";
import { ProviderAuthHelper, ProviderSettingsHelper, ProviderSyncHelper, AnnouncementsHelper } from "../helpers";
import { getFreePlayProviders, getProvider } from "../providers";
import { Branding, isLocked, lockedProviderId } from "../branding";
import SoundPlayer from "react-native-sound-player";
import { FreePlayLogo } from "../components";

type Props = { navigateTo(page: string, data?: any): void; };

export const SplashScreen = (props: Props) => {
  const { t } = useTranslation();
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(0.95)).current;
  const dotOpacity = useRef(new Animated.Value(0)).current;
  const [showConnecting, setShowConnecting] = useState(false);

  const updateResumeScreen = useRef<string | null>(null);

  const loadData = async () => {
    await CachedData.loadFileVersions();
    CachedData.resolution = await CachedData.getAsyncStorage("resolution") || "720";

    CachedData.providerId = await CachedData.getAsyncStorage("providerId");
    CachedData.pairingData = await CachedData.getAsyncStorage("pairingData");
    CachedData.currentPlan = await CachedData.getAsyncStorage("currentPlan");
    // Hydrate cached remote manifests and saved custom providers before checking connections (offline-first).
    await ProviderSyncHelper.hydrateAll();
    await ProviderSettingsHelper.loadAll();
    await AnnouncementsHelper.load();
    await ScheduleSync.load();
    await CachedData.loadShowSlideTitles((Branding as { showSlideTitles?: boolean }).showSlideTitles ?? false);
    await TutorialHelper.load();
    if (CachedData.providerId && CachedData.pairingData) {
      const provider = getProvider(CachedData.providerId);
      provider?.setPairingData?.(CachedData.pairingData);
    }

    const connectedProviders: string[] = [];
    for (const providerInfo of getFreePlayProviders()) {
      if (providerInfo.implemented) {
        const isConnected = await ProviderAuthHelper.isConnected(providerInfo.id);
        if (isConnected) {
          connectedProviders.push(providerInfo.id);
        }
      }
    }
    CachedData.connectedProviders = connectedProviders;
    if (ScheduleSync.isScheduled() || CachedData.providerId) identifyChurch();
    updateResumeScreen.current = await AppUpdater.takeResumeScreen();
    return connectedProviders;
  };

  // Paired screens tag analytics with their church so curriculum usage can be counted per church.
  const identifyChurch = async () => {
    try {
      const status = await ApiHelper.getAnonymous(`/devices/status/${await DeviceHelper.getDeviceId()}`, "MessagingApi");
      if (status?.paired) Utilities.setChurch(status.churchId);
    } catch {
      // Offline or unreachable: try again next launch.
    }
  };

  const navigate = (connectedProviders: string[]) => {
    if (ScheduleSync.isScheduled()) {
      props.navigateTo("scheduledPlayer");
      return;
    }
    // An update restarted the app while it waited on the plan screen; go back there, not to the library.
    if (updateResumeScreen.current === "planDownload" && CachedData.providerId) {
      props.navigateTo("planDownload");
      return;
    }
    if (connectedProviders.length > 0) {
      const firstProviderId = connectedProviders[0];
      CachedData.activeProvider = firstProviderId;
      props.navigateTo("contentBrowser", { providerId: firstProviderId, folderStack: [] });
      return;
    }
    if (isLocked && lockedProviderId) {
      // White-labeled forks lock to one provider — skip the picker.
      const provider = getProvider(lockedProviderId);
      if (provider && !provider.requiresAuth) {
        CachedData.activeProvider = lockedProviderId;
        props.navigateTo("contentBrowser", { providerId: lockedProviderId, folderStack: [] });
        return;
      }
      const authType = provider?.authTypes?.[0];
      const authScreen = authType === "oauth_pkce" ? "providerOAuth"
        : authType === "form_login" ? "providerFormLogin"
          : authType === "network_discovery" ? "providerDiscovery"
            : "providerDeviceAuth";
      props.navigateTo(authScreen, { providerId: lockedProviderId });
      return;
    }
    props.navigateTo("providers");
  };

  useEffect(() => {
    SoundPlayer.playSoundFile("launch", "mp3");

    // Fade in + scale up the logo
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 800,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true
      }),
      Animated.timing(scaleAnim, {
        toValue: 1,
        duration: 800,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true
      })
    ]).start();

    // Show pulsing loading dot after 1 second
    const dotTimer = setTimeout(() => {
      Animated.timing(dotOpacity, {
        toValue: 1,
        duration: 300,
        useNativeDriver: true
      }).start(() => {
        Animated.loop(
          Animated.sequence([
            Animated.timing(dotOpacity, {
              toValue: 0.3,
              duration: 800,
              easing: Easing.inOut(Easing.sin),
              useNativeDriver: true
            }),
            Animated.timing(dotOpacity, {
              toValue: 1,
              duration: 800,
              easing: Easing.inOut(Easing.sin),
              useNativeDriver: true
            })
          ])
        ).start();
      });
    }, 1000);

    // Surface "Connecting..." text after 1.5s for users who haven't navigated yet
    const connectingTimer = setTimeout(() => setShowConnecting(true), 1500);

    // Navigate as soon as data loads, but ensure minimum 1.2s display for branding
    const minDisplayTime = new Promise<void>(resolve => setTimeout(resolve, 1200));
    Promise.all([minDisplayTime, loadData()]).then(([, connectedProviders]) => {
      navigate(connectedProviders);
      if (ScheduleSync.isScheduled()) ScheduleSync.sync();
      else {
        PlanSync.syncCurrentPlan();
        DeviceHeartbeat.beat();
      }
      AnnouncementsHelper.sync();
      ProviderSyncHelper.syncRemote();
    });

    return () => { clearTimeout(dotTimer); clearTimeout(connectingTimer); };
  }, []);

  return (
    <View style={Styles.splashMaincontainer} testID="splash-root">
      <Animated.View style={{
        opacity: fadeAnim,
        transform: [{ scale: scaleAnim }],
        alignItems: "center"
      }}>
        <FreePlayLogo size="large" showText={true} />
        <Animated.View style={{
          opacity: dotOpacity,
          marginTop: 24,
          width: 24,
          height: 24,
          borderRadius: 12,
          backgroundColor: Colors.primary
        }} />
        {showConnecting && (
          <Text
            style={{
              color: Colors.textSubtle,
              fontSize: Typography.bodyMedium,
              marginTop: 16,
              letterSpacing: 0.5
            }}>
            {t("splash.connecting")}
          </Text>
        )}
      </Animated.View>
    </View>
  );

};
