import React, { useEffect, useRef } from "react";
import { View, Text, TouchableHighlight, ActivityIndicator, BackHandler, ImageBackground } from "react-native";
import { useTranslation } from "react-i18next";
import Icon from "react-native-vector-icons/MaterialIcons";
import { CachedData, Styles, DownloadIndex, ProviderAuthHelper, ProviderReach, StorageManager, Typography, Utilities } from "../helpers";
import { Colors } from "../helpers/Styles";
import { DimensionHelper } from "../helpers/DimensionHelper";
import { CurrentPlan } from "@churchapps/content-providers";
import { getProvider } from "../providers";
import LinearGradient from "react-native-linear-gradient";
import { CantConnect } from "../components/CantConnect";
import { IncompleteDownload } from "../components/IncompleteDownload";

type Props = {
  navigateTo(page: string): void;
  sidebarState: (state: boolean) => void;
  sidebarExpanded?: boolean;
};

export const PlanDownloadScreen = (props: Props) => {
  const { t } = useTranslation();
  const [plan, setPlan] = React.useState<CurrentPlan | null>(null);
  const [totalItems, setTotalItems] = React.useState(0);
  const [cachedItems, setCachedItems] = React.useState(0);
  const [ready, setReady] = React.useState(false);
  const [failedCount, setFailedCount] = React.useState(0);
  const [refreshKey, setRefreshKey] = React.useState("");
  const [loadFailed, setLoadFailed] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [offlineCheck, setOfflineCheck] = React.useState(false);
  const [cantConnect, setCantConnect] = React.useState(false);

  const updateCounts = (cached: number, total: number): void => {
    setCachedItems(cached);
    setTotalItems(total);
  };

  const downloadKey = React.useMemo(
    () => DownloadIndex.generateKey("plan", { planId: plan?.id || "", contentPath: plan?.id || "" }),
    [plan?.id]
  );

  const handleStart = () => {
    StorageManager.touchEntry(downloadKey);
    Utilities.trackCurriculum(CachedData.providerId, "player");
    props.navigateTo("player");
  };

  const retryNote = loadFailed ? <Text style={{ ...Styles.smallerWhiteText, color: "#CCCCCC" }}>{t("planDownload.showingSaved")}</Text> : null;

  const getVersion = () => {
    const pkg = require("../../package.json");
    return (
      <Text style={{ ...Styles.smallWhiteText, textAlign: "left", fontSize: Typography.labelSmall, paddingBottom: 15, color: "#999999", paddingTop: 15 }}>
        {t("common.version", { version: pkg.version })}
      </Text>
    );
  };

  const getContent = () => {
    if (!plan) return <ActivityIndicator size="small" color="gray" animating={true} />;
    if (ready && failedCount > 0) {
      return (
        <>
          <Text style={Styles.H2}>{plan.title || t("planDownload.fallbackName")}</Text>
          {plan.serviceDate && (
            <Text style={Styles.H3}>{Utilities.formatServiceDate(plan.serviceDate)}</Text>
          )}
          {retryNote}
          <IncompleteDownload failed={failedCount} total={totalItems} onRetry={startDownload} onPlay={handleStart} />
          {getVersion()}
        </>
      );
    }
    if (ready && cachedItems === totalItems) {
      return (
        <>
          <Text style={Styles.H2}>{plan.title || t("planDownload.fallbackName")}</Text>
          {plan.serviceDate && (
            <Text style={Styles.H3}>{Utilities.formatServiceDate(plan.serviceDate)}</Text>
          )}
          {retryNote}
          <TouchableHighlight
            testID="plan-download-start-btn"
            style={{
              ...Styles.smallMenuClickable,
              backgroundColor: "#C2185B",
              width: DimensionHelper.wp("18%"),
              marginTop: DimensionHelper.hp("1%"),
              borderRadius: 5
            }}
            underlayColor={"#E91E63"}
            onPress={() => handleStart()}
            hasTVPreferredFocus={true}
          >
            <Text style={{ ...Styles.smallWhiteText, width: "100%" }} numberOfLines={1}>
              {t("planDownload.startPlan")}
            </Text>
          </TouchableHighlight>
          {getVersion()}
        </>
      );
    }
    return (
      <>
        <Text style={Styles.H2}>{plan.title || t("planDownload.fallbackName")}</Text>
        {plan.serviceDate && (
          <Text style={Styles.H3}>{Utilities.formatServiceDate(plan.serviceDate)}</Text>
        )}
        <TouchableHighlight
          style={{
            ...Styles.smallMenuClickable,
            backgroundColor: "#999999",
            width: DimensionHelper.wp("35%"),
            marginTop: DimensionHelper.hp("1%"),
            borderRadius: 5
          }}
          underlayColor={"#999999"}
        >
          <Text style={{ ...Styles.smallWhiteText, width: "100%" }} numberOfLines={1}>
            {t("planDownload.downloadingItem", { current: Math.min(cachedItems + 1, totalItems), total: totalItems })}
          </Text>
        </TouchableHighlight>
        {getVersion()}
      </>
    );
  };

  const loadData = async () => {
    setLoading(true);
    setLoadFailed(false);
    setCantConnect(false);

    // The saved plan starts right away and stays playable when the newest one can't be loaded, unless this TV was paired to another plan type since.
    const pairing = JSON.stringify([CachedData.providerId, CachedData.pairingData]);
    const savedFor = await CachedData.getAsyncStorage("currentPlanPairing");
    const cachedPlan = !savedFor || savedFor === pairing ? await CachedData.getAsyncStorage("currentPlan") : null;
    hasSavedPlan.current = !!cachedPlan;
    setPlan(cachedPlan);

    try {
      const providerId = CachedData.providerId;
      if (!providerId) { setLoadFailed(true); setLoading(false); return; }

      const provider = getProvider(providerId);
      if (!provider?.getCurrentPlan) { setLoadFailed(true); setLoading(false); return; }

      const { result: currentPlan, unreachable } = await ProviderReach.watch(async () => provider.getCurrentPlan(await ProviderAuthHelper.refreshIfNeeded(providerId)));
      setCantConnect(unreachable);
      if (!currentPlan) { setLoadFailed(true); setLoading(false); return; }

      setPlan(currentPlan);
      CachedData.currentPlan = currentPlan;
      await CachedData.setAsyncStorage("currentPlan", currentPlan);
      await CachedData.setAsyncStorage("currentPlanPairing", pairing);
    } catch (ex) {
      console.error("Error loading plan:", ex);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  };

  // The stored plan and the freshly fetched one can both start a download; only the latest one may mark the plan ready.
  const downloadRun = useRef(0);
  const hasSavedPlan = useRef(false);
  const planRef = useRef(plan);
  planRef.current = plan;

  const startDownload = async () => {
    const plan = planRef.current;
    if (!plan) return;
    const run = ++downloadRun.current;
    const files = plan.files || [];
    if (files.length === 0) {
      CachedData.messageFiles = [];
      setReady(true);
      return;
    }
    CachedData.messageFiles = files;
    await CachedData.setAsyncStorage("messageFiles", files);
    setReady(false);
    setFailedCount(0);
    await StorageManager.ensureFreeSpace([downloadKey]);
    CachedData.prefetch(files, updateCounts).then(failed => {
      if (run !== downloadRun.current) return;
      // The saved plan's links can be too old to download from; the newest plan arrived meanwhile, so use its links.
      if (failed.length > 0 && planRef.current !== plan) { startDownload(); return; }
      setFailedCount(failed.length);
      setReady(true);
      DownloadIndex.addEntry({
        downloadKey,
        source: "plan",
        title: plan.title || t("planDownload.fallbackName"),
        messageFiles: files,
        downloadedAt: Date.now()
      });
    });
  };

  const handleBack = () => {
    props.sidebarState(true);
  };

  const init = () => {
    const timer = setInterval(() => {
      setRefreshKey(new Date().getTime().toString());
    }, 60 * 60 * 1000);

    const backHandler = BackHandler.addEventListener("hardwareBackPress", () => {
      handleBack();
      return true;
    });

    setTimeout(() => setOfflineCheck(true), 5000);

    return () => {
      clearInterval(timer);
      backHandler.remove();
    };
  };

  useEffect(init, []);
  useEffect(() => { loadData(); }, [refreshKey]);
  useEffect(() => { if (plan && plan.files) startDownload(); }, [plan?.id, (plan?.files || []).map(f => CachedData.fileKey(f)).join("\n")]);
  useEffect(() => { if (failedCount > 0) startDownload(); }, [plan]);
  useEffect(() => {
    if (offlineCheck && loading && !hasSavedPlan.current) props.navigateTo("offline");
  }, [offlineCheck]);

  const retry = () => { setLoadFailed(false); setRefreshKey(new Date().getTime().toString()); };

  if (loadFailed && !plan && cantConnect) {
    return (
      <View style={{ ...Styles.menuScreen, flex: 1, width: DimensionHelper.wp("100%") }}>
        <CantConnect name={getProvider(CachedData.providerId)?.name} onRetry={retry} onOpenDownloads={() => props.navigateTo("downloads")} />
      </View>
    );
  }

  if (loadFailed && !plan) {
    return (
      <View testID="plan-download-load-failed" style={{ ...Styles.menuScreen, flex: 1, width: DimensionHelper.wp("100%"), justifyContent: "center", alignItems: "center" }}>
        <Icon name="error-outline" size={DimensionHelper.wp("4%")} color={Colors.error} />
        <Text style={{ ...Styles.bigWhiteText, marginTop: DimensionHelper.hp("2%") }}>
          {t("planDownload.loadFailed")}
        </Text>
        <Text style={{ ...Styles.whiteText, marginTop: DimensionHelper.hp("1%") }}>
          {t("planDownload.loadFailedSub")}
        </Text>
        <TouchableHighlight
          style={{ backgroundColor: Colors.primaryDark, paddingVertical: DimensionHelper.hp("1.5%"), paddingHorizontal: DimensionHelper.wp("3%"), marginTop: DimensionHelper.hp("3%"), borderRadius: 12 }}
          underlayColor={Colors.primary}
          onPress={retry}
          hasTVPreferredFocus={true}
        >
          <Text style={Styles.smallWhiteText}>{t("planDownload.tryAgain")}</Text>
        </TouchableHighlight>
      </View>
    );
  }

  const contentOverlay = (
    <LinearGradient
      colors={["rgba(0, 0, 0, 1)", "rgba(0, 0, 0, 0)"]}
      start={{ x: 0, y: 1 }}
      end={{ x: 1, y: 0 }}
      style={{ flex: 1 }}
    >
      <View style={{ flex: 9, justifyContent: "flex-end", flexDirection: "column" }}>
        <View style={{ justifyContent: "flex-start", flexDirection: "row", paddingLeft: DimensionHelper.wp("5%") }}>
          <View style={{ maxWidth: "60%" }}>{getContent()}</View>
        </View>
      </View>
      <View style={{ flex: 1 }}></View>
    </LinearGradient>
  );

  return (
    <View testID="plan-download-root" style={{ ...Styles.menuScreen, flex: 1, flexDirection: "row" }}>
      {plan?.thumbnail ? (
        <ImageBackground source={{ uri: plan.thumbnail }} resizeMode="contain" style={{ flex: 1, width: "100%" }}>
          {contentOverlay}
        </ImageBackground>
      ) : (
        <LinearGradient
          colors={["#1a0f17", "#3d1a36", "#0f0a16"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{ flex: 1, width: "100%" }}
        >
          {contentOverlay}
        </LinearGradient>
      )}
    </View>
  );
};
