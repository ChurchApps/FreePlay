import React, { useEffect, useRef } from "react";
import { View, Text, TouchableHighlight, BackHandler, ImageBackground, Animated } from "react-native";
import { useTranslation } from "react-i18next";
import Icon from "react-native-vector-icons/MaterialIcons";
import { DimensionHelper } from "../helpers/DimensionHelper";
import { CachedData, Styles, Colors, DownloadIndex, StorageManager } from "../helpers";
import LinearGradient from "react-native-linear-gradient";
import { ContentFolder } from "../interfaces";
import { getProvider } from "../providers";
import { SvgUri } from "react-native-svg";
import { IncompleteDownload } from "../components/IncompleteDownload";

type Props = {
  navigateTo(page: string, data?: any): void;
  providerId: string;
  coverImage?: string;
  title?: string;
  description?: string;
  startIndex: number;
  folderStack?: ContentFolder[];
};

export const ProviderDownloadScreen = (props: Props) => {
  const { t } = useTranslation();
  const [totalItems, setTotalItems] = React.useState(CachedData.totalCachableItems);
  const [cachedItems, setCachedItems] = React.useState(CachedData.cachedItems);
  const [currentFileProgress, setCurrentFileProgress] = React.useState(0);
  const [ready, setReady] = React.useState(false);
  const [mode, setMode] = React.useState<"choosing" | "downloading" | "incomplete" | "ready">("choosing");
  const [failedCount, setFailedCount] = React.useState(0);
  const [focusedBtn, setFocusedBtn] = React.useState<"download" | "stream">("download");
  const buttonFadeAnim = useRef(new Animated.Value(0)).current;

  const updateCounts = (cached: number, total: number): void => {
    setCachedItems(cached);
    setTotalItems(total);
  };

  const updateFileProgress = (progress: number): void => {
    setCurrentFileProgress(progress);
  };

  // The selected folder is the last in the stack; key by its path so same-named venues under different lessons don't collide
  const selectedFolder = props.folderStack?.[props.folderStack.length - 1];
  const parentFolder = props.folderStack && props.folderStack.length > 1 ? props.folderStack[props.folderStack.length - 2] : undefined;
  // Only a Lessons.church venue (e.g. "Midweek / Classroom") is named after its parent lesson; add-ons and other providers keep their own title
  const lessonFolder = selectedFolder?.path?.startsWith("/lessons/") ? parentFolder : undefined;
  const downloadKey = React.useMemo(
    () => DownloadIndex.generateKey("provider", { providerId: props.providerId, title: selectedFolder?.path || props.title || "" }),
    [props.providerId, props.title, selectedFolder?.path]
  );

  // Cover image for the Downloads card: same chain as the background, but never the provider logo
  const getEntryImage = () => {
    if (props.coverImage) return props.coverImage;
    if (props.folderStack) {
      for (let i = props.folderStack.length - 1; i >= 0; i--) {
        if (props.folderStack[i].thumbnail) return props.folderStack[i].thumbnail;
      }
    }
    return undefined;
  };

  const handleStart = () => {
    StorageManager.touchEntry(downloadKey);
    props.navigateTo("player", {
      providerId: props.providerId,
      providerStartIndex: props.startIndex,
      folderStack: props.folderStack
    });
  };

  const handleStream = () => {
    props.navigateTo("player", {
      providerId: props.providerId,
      providerStartIndex: props.startIndex,
      streaming: true,
      folderStack: props.folderStack
    });
  };

  const handleDownload = () => {
    setFailedCount(0);
    setMode("downloading");
    startDownload();
  };

  const getContent = () => {
    if (mode === "choosing") {
      const btnBase = { width: DimensionHelper.wp("18%"), height: DimensionHelper.hp("7%"), borderRadius: 12, justifyContent: "center" as const, alignItems: "center" as const, borderWidth: 2 };
      const focusedStyle = { backgroundColor: Colors.primaryDark, borderColor: Colors.primary };
      const unfocusedStyle = { backgroundColor: Colors.surface, borderColor: Colors.borderSubtle };
      return (<>
        <Text style={Styles.H2}>{props.title || t("providerDownload.fallbackTitle")}</Text>
        {props.description && (
          <Text style={{ ...Styles.smallerWhiteText, color: Colors.textLight }}>{props.description}</Text>
        )}
        <View style={{ flexDirection: "row", marginTop: DimensionHelper.hp("1%"), gap: DimensionHelper.wp("1%") }}>
          <TouchableHighlight testID="pd-download-btn" style={{ ...btnBase, ...(focusedBtn === "download" ? focusedStyle : unfocusedStyle) }} underlayColor={Colors.primary} onPress={handleDownload} onFocus={() => setFocusedBtn("download")} hasTVPreferredFocus={true}>
            <Text style={Styles.smallWhiteText} numberOfLines={1}>{t("providerDownload.download")}</Text>
          </TouchableHighlight>
          <TouchableHighlight testID="pd-stream-btn" style={{ ...btnBase, ...(focusedBtn === "stream" ? focusedStyle : unfocusedStyle) }} underlayColor={Colors.primary} onPress={handleStream} onFocus={() => setFocusedBtn("stream")}>
            <Text style={Styles.smallWhiteText} numberOfLines={1}>{t("providerDownload.stream")}</Text>
          </TouchableHighlight>
        </View>
      </>);
    }

    if (mode === "incomplete") {
      return (<>
        <Text style={Styles.H2}>{props.title || t("providerDownload.fallbackTitle")}</Text>
        <IncompleteDownload failed={failedCount} total={totalItems} onRetry={handleDownload} onPlay={handleStart} />
      </>);
    }

    if (mode === "ready") {
      return (<>
        <Text style={Styles.H2}>{props.title || t("providerDownload.fallbackTitle")}</Text>
        {props.description && (
          <Text style={{ ...Styles.smallerWhiteText, color: Colors.textLight }}>{props.description}</Text>
        )}
        <Animated.View style={{ opacity: buttonFadeAnim }}>
          <TouchableHighlight testID="pd-play-btn" style={{ backgroundColor: Colors.primaryDark, width: DimensionHelper.wp("18%"), height: DimensionHelper.hp("7%"), marginTop: DimensionHelper.hp("1%"), borderRadius: 12, justifyContent: "center", alignItems: "center", flexDirection: "row" }} underlayColor={Colors.primary} onPress={() => { handleStart(); }} hasTVPreferredFocus={true}>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <Icon name="play-arrow" size={DimensionHelper.wp("2.5%")} color="#fff" />
              <Text style={{ ...Styles.smallWhiteText, marginLeft: 4 }} numberOfLines={1}>{t("providerDownload.start")}</Text>
            </View>
          </TouchableHighlight>
        </Animated.View>
      </>);
    }

    // mode === "downloading"
    let progress = 0;
    if (totalItems > 0) {
      progress = ((cachedItems + currentFileProgress) / totalItems) * 100;
    }
    const buttonHeight = DimensionHelper.hp("6%");
    return (
      <>
        <Text style={Styles.H2}>{props.title || t("providerDownload.fallbackTitle")}</Text>
        {props.description && (
          <Text style={{ ...Styles.smallerWhiteText, color: Colors.textLight }}>{props.description}</Text>
        )}
        <View style={{ width: DimensionHelper.wp("35%"), height: buttonHeight, marginTop: DimensionHelper.hp("1%"), borderRadius: 5, overflow: "hidden", backgroundColor: Colors.progressBackground, position: "relative" }}>
          <View style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${progress}%`, backgroundColor: Colors.primaryDark, borderRadius: 5 }} />
          <TouchableHighlight style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0, justifyContent: "center", alignItems: "center" }} underlayColor={"rgba(255,255,255,0.1)"}>
            <Text style={{ ...Styles.smallWhiteText }} numberOfLines={1}>{t("providerDownload.downloadingItem", { current: Math.min(cachedItems + 1, totalItems), total: totalItems })}</Text>
          </TouchableHighlight>
        </View>
      </>
    );
  };

  const startDownload = async () => {
    const files = CachedData.messageFiles;
    if (files && files.length > 0) {
      setReady(false);
      await StorageManager.ensureFreeSpace([downloadKey]);
      CachedData.prefetch(files, updateCounts, updateFileProgress).then(failed => {
        setFailedCount(failed.length);
        if (failed.length > 0) setMode("incomplete");
        setReady(true);
        DownloadIndex.addEntry({
          downloadKey,
          source: "provider",
          providerId: props.providerId,
          title: lessonFolder?.title || props.title,
          description: lessonFolder ? (selectedFolder?.title || props.title) : props.description,
          image: getEntryImage(),
          messageFiles: files,
          downloadedAt: Date.now()
        });
      });
    } else {
      setReady(true);
    }
  };

  const handleBack = () => {
    props.navigateTo("contentBrowser", {
      providerId: props.providerId,
      folderStack: props.folderStack?.slice(0, -1) || []
    });
  };

  const init = () => {
    const backHandler = BackHandler.addEventListener("hardwareBackPress", () => { handleBack(); return true; });

    // Skip choice screen if all files are already cached
    const files = CachedData.messageFiles;
    if (files && files.length > 0) {
      CachedData.allFilesCached(files).then(allCached => {
        if (allCached) {
          setCachedItems(files.length);
          setTotalItems(files.length);
          setReady(true);
          setMode("ready");
        }
      });
    }

    return () => {
      backHandler.remove();
    };
  };

  useEffect(init, []);
  useEffect(() => {
    if (ready && cachedItems === totalItems && mode === "downloading" && failedCount === 0) {
      setMode("ready");
      Animated.timing(buttonFadeAnim, {
        toValue: 1,
        duration: 300,
        useNativeDriver: true
      }).start();
    }
  }, [ready, cachedItems, totalItems, mode]);
  useEffect(() => {
    if (mode === "ready") {
      Animated.timing(buttonFadeAnim, {
        toValue: 1,
        duration: 300,
        useNativeDriver: true
      }).start();
    }
  }, [mode]);

  // Use cover image, fall back to parent folder image, then provider logo
  const getBackgroundImage = () => {
    const image = getEntryImage();
    if (image) return { uri: image, isSvg: false };
    const provider = getProvider(props.providerId);
    const logo = provider?.logos?.dark || provider?.logos?.light;
    if (logo) {
      const isSvg = logo.toLowerCase().endsWith(".svg");
      return { uri: logo, isSvg };
    }
    return undefined;
  };
  const background = getBackgroundImage();

  const content = (
    <LinearGradient colors={["rgba(0, 0, 0, 1)", "rgba(0, 0, 0, 0)"]} start={{ x: 0, y: 1 }} end={{ x: 1, y: 0 }} style={{ flex: 1 }}>
      <View style={{ flex: 9, justifyContent: "flex-end", flexDirection: "column" }}>
        <View style={{ justifyContent: "flex-start", flexDirection: "row", paddingLeft: DimensionHelper.wp("5%") }}>
          <View style={{ maxWidth: "60%" }}>
            {getContent()}
          </View>
        </View>
      </View>
      <View style={{ flex: 1 }}></View>
    </LinearGradient>
  );

  return (
    <View style={{ ...Styles.menuScreen, flex: 1, flexDirection: "row" }} testID={`pd-root-${mode}`}>
      {background && !background.isSvg ? (
        <ImageBackground source={{ uri: background.uri }} resizeMode="contain" style={{ flex: 1, width: "100%" }}>
          {content}
        </ImageBackground>
      ) : background?.isSvg ? (
        <View style={{ flex: 1, width: "100%" }}>
          <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, justifyContent: "center", alignItems: "center", opacity: 0.3 }}>
            <SvgUri uri={background.uri} width="50%" height="50%" />
          </View>
          {content}
        </View>
      ) : (
        <View style={{ flex: 1, width: "100%" }}>
          {content}
        </View>
      )}
    </View>
  );
};
