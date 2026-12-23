import React, { useEffect, useRef } from "react";
import { CachedData, DeviceHeartbeat, Styles, ScheduleClock, ScheduleSync } from "../helpers";
import { SplashScreen, PlayerScreen, SettingsScreen, PlanPairingScreen, PlanDownloadScreen, ScheduledPlayerScreen, ContentBrowserScreen, ProviderDeviceAuthScreen, ProvidersScreen, AddProviderScreen, ProviderSettingsScreen, ProviderFormLoginScreen, ProviderOAuthScreen, ProviderDiscoveryScreen, ProviderDownloadScreen, DownloadsScreen } from "../screens";
import { DimensionHelper } from "../helpers/DimensionHelper";
import { AppUpdater } from "../helpers/AppUpdater";
import { UsageHelper } from "../helpers/UsageHelper";
import { View, Platform, TVEventControl, Animated, AppState, useTVEventHandler } from "react-native";
import { NavWrapper } from "./NavWrapper";
import { OfflineScreen } from "../screens/OfflineScreen";
import PrivacyPolicyScreen from "../screens/PrivacyPolicyScreen";

const noteRemoteUse = () => AppUpdater.touch();

export const Navigator = () => {
  const [currentScreen, setCurrentScreen] = React.useState("splash");
  const [currentData, setCurrentData] = React.useState<any>(null);
  const [dimensions, setDimensions] = React.useState("1,1");
  const [sidebarExpanded, setSidebarState] = React.useState(false);
  const [, setNavVersion] = React.useState(0);
  const fadeAnim = useRef(new Animated.Value(1)).current;
  const appState = useRef(AppState.currentState as string);

  const handleNavigate = (page: string, data?:any) => {
    AppUpdater.touch();
    if (data) setCurrentData(data); else setCurrentData(null);
    setCurrentScreen(page);
    CachedData.currentScreen = page;

    // Quick fade-in for screen transitions (skip for splash which has its own animation).
    // Player entry uses a longer 400ms fade so the menu→player transition feels less abrupt.
    if (currentScreen !== "splash") {
      const duration = page === "player" || page === "scheduledPlayer" ? 400 : 200;
      fadeAnim.stopAnimation();
      fadeAnim.setValue(0);
      Animated.timing(fadeAnim, { toValue: 1, duration, useNativeDriver: true }).start();
    }
  };

  const sidebarState = (state: boolean = true) => {
    setSidebarState(state);
  };

  useTVEventHandler(noteRemoteUse);

  // The sidebar reads CachedData while it renders; screens that change what it lists call this so it redraws now.
  const refreshNav = () => setNavVersion(v => v + 1);

  let screen = <></>;
  switch (currentScreen) {
    case "splash": screen = (<SplashScreen navigateTo={handleNavigate} />); break;
    case "planPairing": screen = (<PlanPairingScreen navigateTo={handleNavigate} sidebarState={sidebarState} sidebarExpanded={sidebarExpanded} />); break;
    case "schedulePairing": screen = (<PlanPairingScreen scheduled navigateTo={handleNavigate} sidebarState={sidebarState} sidebarExpanded={sidebarExpanded} />); break;
    case "scheduledPlayer": screen = (<ScheduledPlayerScreen navigateTo={handleNavigate} />); break;
    case "planDownload": screen = (<PlanDownloadScreen navigateTo={handleNavigate} sidebarState={sidebarState} sidebarExpanded={sidebarExpanded} />); break;
    case "offline": screen = (<OfflineScreen navigateTo={handleNavigate} />); break;
    case "player": screen = (<PlayerScreen navigateTo={handleNavigate} providerId={currentData?.providerId} providerStartIndex={currentData?.providerStartIndex} streaming={currentData?.streaming} folderStack={currentData?.folderStack} downloadedLesson={currentData?.downloadedLesson || currentData?.announcements} />); break;
    case "downloads": screen = (<DownloadsScreen navigateTo={handleNavigate} sidebarState={sidebarState} sidebarExpanded={sidebarExpanded} />); break;
    case "settings": screen = (<SettingsScreen navigateTo={handleNavigate} sidebarState={sidebarState} sidebarExpanded={sidebarExpanded} />); break;

    // Content Provider screens
    case "contentBrowser": screen = (<ContentBrowserScreen navigateTo={handleNavigate} sidebarState={sidebarState} sidebarExpanded={sidebarExpanded} providerId={currentData?.providerId} folderStack={currentData?.folderStack} pickAnnouncements={currentData?.pickAnnouncements} />); break;
    case "providerDeviceAuth": screen = (<ProviderDeviceAuthScreen navigateTo={handleNavigate} sidebarState={sidebarState} sidebarExpanded={sidebarExpanded} providerId={currentData?.providerId} />); break;
    case "providerFormLogin": screen = (<ProviderFormLoginScreen navigateTo={handleNavigate} sidebarState={sidebarState} sidebarExpanded={sidebarExpanded} providerId={currentData?.providerId} />); break;
    case "providerOAuth": screen = (<ProviderOAuthScreen navigateTo={handleNavigate} sidebarState={sidebarState} sidebarExpanded={sidebarExpanded} providerId={currentData?.providerId} />); break;
    case "providerDiscovery": screen = (<ProviderDiscoveryScreen navigateTo={handleNavigate} sidebarState={sidebarState} sidebarExpanded={sidebarExpanded} providerId={currentData?.providerId} />); break;
    case "providerDownload": screen = (<ProviderDownloadScreen navigateTo={handleNavigate} providerId={currentData?.providerId} coverImage={currentData?.coverImage} title={currentData?.title} description={currentData?.description} startIndex={currentData?.startIndex ?? 0} folderStack={currentData?.folderStack} />); break;
    case "providers": screen = (<ProvidersScreen navigateTo={handleNavigate} sidebarState={sidebarState} sidebarExpanded={sidebarExpanded} />); break;
    case "addProvider": screen = (<AddProviderScreen navigateTo={handleNavigate} sidebarState={sidebarState} sidebarExpanded={sidebarExpanded} />); break;
    case "providerSettings": screen = (<ProviderSettingsScreen navigateTo={handleNavigate} sidebarState={sidebarState} sidebarExpanded={sidebarExpanded} providerId={currentData?.providerId} refreshNav={refreshNav} />); break;

    case "PrivacyPolicy": screen = (<PrivacyPolicyScreen navigateTo={handleNavigate} /> ); break;
  }

  useEffect(() => { UsageHelper.trackScreen(currentScreen); }, [currentScreen]);

  const viewStyle = {};

  const init = () => {
    // Enable TV Menu key handling on tvOS so it triggers BackHandler instead of exiting the app
    if (Platform.isTV) {
      TVEventControl.enableTVMenuKey();
    }

    DimensionHelper.listenOrientationChange(this, () => {
      setDimensions(DimensionHelper.wp("100%") + "," + DimensionHelper.hp("100%"));
    });

    return destroy;
  };

  const destroy = () => {
    if (Platform.isTV) {
      TVEventControl.disableTVMenuKey();
    }
    DimensionHelper.removeOrientationListener();
    //Dimensions.removeEventListener('change', () => {});
  };

  useEffect(init, []);

  useEffect(() => DeviceHeartbeat.onSwitch(target => handleNavigate(target.page, target.data)), []);

  // Fire TV resumes the app on whatever screen was showing; a paired TV goes back to its schedule and refreshes.
  useEffect(() => {
    const sub = AppState.addEventListener("change", next => {
      if (ScheduleClock.returnsToSchedule(ScheduleSync.isScheduled(), CachedData.currentScreen, appState.current, next)) handleNavigate("scheduledPlayer");
      if (ScheduleSync.isScheduled() && next === "active" && /inactive|background/.test(appState.current)) ScheduleSync.syncOnWake();
      appState.current = next;
    });
    return () => sub.remove();
  }, []);
  if (dimensions !== "1,1") console.log(dimensions);

  const fullScreenScreens = ["splash", "player", "scheduledPlayer", "providerDownload"];

  if (fullScreenScreens.indexOf(currentScreen) > -1) {
    return (<View style={Styles.splashMaincontainer}>
      <Animated.View style={[viewStyle, { opacity: fadeAnim, flex: 1, width: "100%" }]}>
        {screen}
      </Animated.View>
    </View>);
  } else {
    return (<View style={Styles.maincontainer}>
      <Animated.View style={{ opacity: fadeAnim, flex: 1, width: "100%" }}>
        <NavWrapper screen={screen} navigateTo={handleNavigate} sidebarState={sidebarState} sidebarExpanded={sidebarExpanded} />
      </Animated.View>
    </View>);
  }

};
