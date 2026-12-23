import React, { useCallback, useRef } from "react";
import { HWEvent, BackHandler, useTVEventHandler, Pressable, Platform, View, StyleSheet, Animated, Dimensions } from "react-native";
import Icon from "react-native-vector-icons/MaterialIcons";
import { ContentFolder, MessageFileInterface } from "../interfaces";
import { CachedData, Utilities } from "../helpers";
import { PlayerHelper } from "../helpers/PlayerHelper";
import { SoundHelper } from "../helpers/SoundHelper";
import { useKeepAwake } from "expo-keep-awake";
import { Message, SelectMessage, MessageHandle, PlayerErrorBoundary, SwipeView, SlideTitleToast, SectionTutorial } from "../components";

type Props = {
  navigateTo(page: string, data?: any): void;
  providerId?: string;
  providerStartIndex?: number;
  streaming?: boolean;
  folderStack?: ContentFolder[];
  downloadedLesson?: boolean;
};

const { width: screenWidth, height: screenHeight } = Dimensions.get("window");

const scaleWidth = (value: number) => (value / 1920) * screenWidth;
const scaleHeight = (value: number) => (value / 1080) * screenHeight;

export const PlayerScreen = (props: Props) => {
  useKeepAwake();

  const [showSelectMessage, setShowSelectMessage] = React.useState(false);
  const showSelectMessageRef = useRef(false);
  const [messageIndex, setMessageIndex] = React.useState(props.providerStartIndex ?? 0);
  const [paused, setPaused] = React.useState(false);
  const pausedRef = useRef(false);
  const [progress, setProgress] = React.useState(0);

  const isProviderMedia = !!props.providerId;

  const messageRef = useRef<MessageHandle>(null);
  const currentTimeRef = useRef(0);
  const durationRef = useRef(0);

  const feedbackAnim = useRef(new Animated.Value(0)).current;
  const showFeedback = (nextPaused: boolean) => {
    feedbackAnim.stopAnimation();
    if (nextPaused) {
      feedbackAnim.setValue(1);
      return;
    }

    Animated.sequence([
      Animated.timing(feedbackAnim, { toValue: 1, duration: 150, useNativeDriver: true }),
      Animated.delay(1000),
      Animated.timing(feedbackAnim, { toValue: 0, duration: 300, useNativeDriver: true })
    ]).start();
  };

  const init = () => {
    Utilities.trackCurriculum(props.providerId, "player");
    const backHandler = BackHandler.addEventListener("hardwareBackPress", () => { handleBack(); return true; });
    return () => {
      backHandler.remove();
    };
  };

  const applyPauseState = (nextPaused: boolean) => {
    if (pausedRef.current === nextPaused) return;
    SoundHelper.playClick();
    pausedRef.current = nextPaused;
    setPaused(nextPaused);
    showFeedback(nextPaused);

    if (nextPaused) stopTimer();
    else startTimer();
  };

  const handlePlayPause = () => {
    applyPauseState(!pausedRef.current);
  };

  const handleRemoteEvent = (evt: HWEvent) => {
    if (showSelectMessageRef.current) return;
    switch (PlayerHelper.remoteAction(evt.eventType, evt.eventKeyAction)) {
      case "next": handleSkipForward(); break;
      case "seekForward": handleRight(); break;
      case "previous": handleSkipBack(); break;
      case "seekBack": handleLeft(); break;
      case "overview": handleUp(); break;
      case "back": handleBack(); break;
      case "playPause": handlePlayPause(); break;
      case "pause": applyPauseState(true); break;
      case "play": applyPauseState(false); break;
    }
  };

  const tvEventRef = useRef(handleRemoteEvent);
  tvEventRef.current = handleRemoteEvent;
  const stableTvEventHandler = useCallback((evt: HWEvent) => { tvEventRef.current(evt); }, []);
  useTVEventHandler(stableTvEventHandler);

  const handleSkipForward = () => { stopTimer(); goForward(); startTimer(); };
  const handleSkipBack = () => { stopTimer(); goBack(); startTimer(); };

  const handleLeft = () => {
    const currentFile = CachedData.messageFiles?.[messageIndex];
    if (PlayerHelper.isVideoFile(currentFile)) {
      const newTime = Math.max(0, currentTimeRef.current - 10);
      messageRef.current?.seek(newTime);
    } else {
      stopTimer(); goBack(); startTimer();
    }
  };
  const handleRight = () => {
    const currentFile = CachedData.messageFiles?.[messageIndex];
    if (PlayerHelper.isVideoFile(currentFile)) {
      messageRef.current?.seek(PlayerHelper.seekTarget(currentTimeRef.current, 10, durationRef.current));
    } else {
      stopTimer(); goForward(); startTimer();
    }
  };
  const handleUp = () => { if (!showSelectMessage) { stopTimer(); setShowSelectMessage(true); } };

  const handleBack = () => {
    if (showSelectMessageRef.current) {
      setShowSelectMessage(false);
      startTimer();
    } else {
      stopTimer();
      if (props.downloadedLesson) {
        props.navigateTo("downloads");
      } else if (isProviderMedia && props.providerId) {
        props.navigateTo("contentBrowser", { providerId: props.providerId, folderStack: (props.folderStack || []).slice(0, -1) });
      } else if (CachedData.providerId) {
        props.navigateTo("planDownload");
      } else {
        props.navigateTo("providers");
      }
    }
  };

  const resetPause = () => {
    if (pausedRef.current) {
      pausedRef.current = false;
      setPaused(false);
    }
    feedbackAnim.stopAnimation();
    feedbackAnim.setValue(0);
  };

  const goForward = () => {
    resetPause();
    const files = CachedData.messageFiles;
    if (!files || files.length === 0) {
      handleBack();
      return;
    }
    const idx = messageIndex + 1;
    if (idx < files.length) setMessageIndex(idx);
    else if (files.some(file => file.loop)) setMessageIndex(0);
    else handleBack();
  };

  const goBack = () => {
    resetPause();
    // Guard against null/undefined messageFiles
    if (!CachedData.messageFiles || CachedData.messageFiles.length === 0) {
      handleBack();
      return;
    }
    const idx = messageIndex - 1;
    if (idx >= 0) setMessageIndex(idx);
    else handleBack();
  };

  const stopTimer = () => {
    if (PlayerHelper.timer) {
      clearTimeout(PlayerHelper.timer);
      PlayerHelper.timer = null;
    }
  };

  const startTimer = () => {
    stopTimer();
    const seconds = PlayerHelper.manualSlideSeconds(CachedData.messageFiles?.[messageIndex]);
    if (seconds <= 0) return;
    PlayerHelper.timer = setTimeout(() => goForward(), seconds * 1000);
  };

  const handleVideoEnd = () => {
    if (!paused) {
      goForward();
    }
  };

  const isDownloaded = (file: MessageFileInterface) => !props.streaming && !CachedData.notDownloaded.has(file.url);

  // An image that will not decode is likely a damaged download; delete it so the next plan download fetches it again.
  const handleMediaError = () => {
    const file = CachedData.messageFiles?.[messageIndex];
    if (file && isDownloaded(file) && !PlayerHelper.isVideoFile(file)) CachedData.discard(file);
    handleVideoEnd();
  };

  const handleMessageSelect = (index: number) => {
    resetPause();
    setShowSelectMessage(false);
    setMessageIndex(index);
    startTimer();
  };

  React.useEffect(init, []);
  React.useEffect(() => { showSelectMessageRef.current = showSelectMessage; }, [showSelectMessage]);
  React.useEffect(() => { pausedRef.current = paused; }, [paused]);
  React.useEffect(() => { if (!paused) startTimer(); else stopTimer(); }, [messageIndex, paused]);

  // A new item starts from zero instead of showing the last video's position and length until it loads.
  React.useEffect(() => { currentTimeRef.current = 0; durationRef.current = 0; setProgress(0); }, [messageIndex]);

  const handleProgress = (data: { currentTime: number, duration: number }) => {
    const { currentTime, duration } = data;
    currentTimeRef.current = currentTime;
    durationRef.current = duration;
    if (duration > 0) setProgress(Math.min(1, currentTime / duration));
  };

  // Check if we have valid files to play
  const hasValidFiles = CachedData.messageFiles && CachedData.messageFiles.length > 0 && CachedData.messageFiles[messageIndex];

  // Navigate back if no valid files
  React.useEffect(() => {
    if (!hasValidFiles && !showSelectMessage) {
      handleBack();
    }
  }, [hasValidFiles, showSelectMessage]);

  // Show select message overlay
  if (showSelectMessage) return <SelectMessage onSelect={handleMessageSelect} currentIndex={messageIndex} />;

  // Guard against missing files - show nothing while navigating back
  if (!hasValidFiles) {
    return null;
  }

  // Get the current file to play
  const currentFile = CachedData.messageFiles[messageIndex];

  const currentFileType = (() => {
    if (!currentFile || !currentFile.url) return "image"; // Default to image if file is invalid
    // Check explicit fileType first
    if (currentFile.fileType === "video") return "video";

    const parts = currentFile.url.split("?")[0].split(".");
    const ext = parts[parts.length - 1].toLowerCase();
    // Detect video by: extension, externalVideos download URL, or Mux stream URL
    if (ext === "webm" || ext === "mp4" || currentFile.url.includes("externalVideos") || currentFile.url.includes("stream.mux.com")) {
      return "video";
    }
    return "image";
  })();

  return (
    <PlayerErrorBoundary onBack={handleBack}>
      <SwipeView onSwipeLeft={handleRight} onSwipeRight={handleLeft} onSwipeDown={handleUp} onSwipeUp={handleBack} style={{ flex: 1 }}>
        <Pressable
          testID="player-root"
          focusable
          hasTVPreferredFocus={!showSelectMessage}
          onPress={Platform.isTV ? undefined : handlePlayPause}
          style={{ flex: 1 }}
        >
          <Message
            ref={messageRef}
            file={currentFile}
            downloaded={isDownloaded(currentFile)}
            paused={paused}
            onProgress={handleProgress}
            onEnd={handleVideoEnd}
            onError={handleMediaError}
          />

          <SlideTitleToast
            title={currentFile?.name}
            triggerKey={`${messageIndex}|${currentFile?.id || currentFile?.url || ""}`}
            enabled={CachedData.showSlideTitles}
            visible={!showSelectMessage}
          />

          <SectionTutorial section="player" visible={!showSelectMessage} />

          <Animated.View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              styles.overlayWrapper,
              { backgroundColor: "rgba(0,0,0,0.5)", opacity: feedbackAnim }
            ]}
          >
            <View style={styles.playPauseButton}>
              <Icon name={paused ? "play-circle-outline" : "pause-circle-outline"} size={scaleHeight(120)} color="#fff" />
            </View>

            {currentFileType === "video" && (
              <View style={styles.progressContainer}>
                <View style={[styles.progressBar, { width: `${progress * 100}%` }]} />
              </View>
            )}
          </Animated.View>
        </Pressable>
      </SwipeView>
    </PlayerErrorBoundary>
  );
};

const styles = StyleSheet.create({
  overlayWrapper: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center"
  },
  playPauseButton: {
    justifyContent: "center",
    alignItems: "center"
  },
  progressContainer: {
    position: "absolute",
    bottom: scaleHeight(50),
    left: scaleWidth(40),
    right: scaleWidth(40),
    height: scaleHeight(10),
    backgroundColor: "rgba(255,255,255,0.3)",
    borderRadius: scaleHeight(5)
  },
  progressBar: {
    height: scaleHeight(10),
    backgroundColor: "#fff",
    borderRadius: scaleHeight(5)
  }
});
