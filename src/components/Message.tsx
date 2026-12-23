import React from "react";
import { useTranslation } from "react-i18next";
import { CachedData, UsageHelper } from "../helpers";
import { Colors } from "../helpers/Styles";
import { MessageFileInterface } from "../interfaces";
import { Image, View, Text, ActivityIndicator, StyleSheet } from "react-native";
import { DimensionHelper } from "../helpers/DimensionHelper";
import { PlayerHelper } from "../helpers/PlayerHelper";
import Video from "react-native-video";
import Icon from "react-native-vector-icons/MaterialIcons";


type Props = {
  file: MessageFileInterface,
  downloaded: boolean,
  paused: boolean,
  onProgress?: (data: { currentTime: number; duration: number }) => void,
  onEnd?: () => void,
  onError?: () => void
};

export type MessageHandle = {
  seek: (time: number) => void;
};

export const Message = React.forwardRef<MessageHandle, Props>((props, ref) => {
  const { t } = useTranslation();
  const videoRef = React.useRef<any>(null);
  const [internalPaused, setInternalPaused] = React.useState(props.paused);
  const [hasError, setHasError] = React.useState(false);
  const [showError, setShowError] = React.useState(false);
  const [isLoading, setIsLoading] = React.useState(true);
  const [showLoadingOverlay, setShowLoadingOverlay] = React.useState(false);
  const errorTimer = React.useRef<NodeJS.Timeout | null>(null);
  // Reconnecting a stream: `attempt` remounts the media, which then resumes at the last position it reached.
  const [attempt, setAttempt] = React.useState(0);
  const [reconnecting, setReconnecting] = React.useState(false);
  const attemptRef = React.useRef(0);
  const positionRef = React.useRef(0);
  const resumeAtRef = React.useRef(0);
  const durationRef = React.useRef(0);

  React.useImperativeHandle(ref, () => ({ seek: (time: number) => { videoRef.current?.seek(time); } }));

  React.useEffect(() => {
    setInternalPaused(props.paused);
  }, [props.paused]);

  React.useEffect(() => {
    setInternalPaused(props.paused);
    setHasError(false);
    setShowError(false);
    setIsLoading(true);
    setShowLoadingOverlay(false);
    setAttempt(0);
    setReconnecting(false);
    attemptRef.current = 0;
    positionRef.current = 0;
    resumeAtRef.current = 0;
    durationRef.current = 0;
    return () => { if (errorTimer.current) clearTimeout(errorTimer.current); errorTimer.current = null; };
  }, [props.file]);

  // Delay showing loading overlay by 1 second to avoid flashing on quick transitions
  React.useEffect(() => {
    let timer: NodeJS.Timeout | null = null;
    if (isLoading && !hasError) {
      timer = setTimeout(() => setShowLoadingOverlay(true), 1000);
    } else {
      setShowLoadingOverlay(false);
    }
    return () => { if (timer) clearTimeout(timer); };
  }, [isLoading, hasError]);

  const sourceUrl = props.file.url || "";
  const needsRemoteSource = !props.downloaded && CachedData.needsRemoteSource(sourceUrl);
  const [remoteSource, setRemoteSource] = React.useState<{ uri: string; headers?: Record<string, string> } | null>(null);

  React.useEffect(() => {
    setRemoteSource(null);
    if (!needsRemoteSource) return;
    let cancelled = false;
    CachedData.remoteSource(sourceUrl).then((source) => { if (!cancelled) setRemoteSource(source); });
    return () => { cancelled = true; };
  }, [needsRemoteSource, sourceUrl, attempt]);

  const handleVideoError = (_error: any) => {
    if (errorTimer.current) return;
    const isStream = !props.downloaded && /^https?:/i.test(sourceUrl);
    const delay = isStream ? PlayerHelper.reconnectDelay(attemptRef.current, positionRef.current > 0) : null;
    if (delay !== null) {
      setReconnecting(true);
      setIsLoading(true);
      errorTimer.current = setTimeout(() => {
        errorTimer.current = null;
        attemptRef.current++;
        resumeAtRef.current = positionRef.current;
        setReconnecting(false);
        setAttempt(attemptRef.current);
      }, delay);
      return;
    }
    setIsLoading(false);
    setHasError(true);
    setShowError(true);
    // Show error briefly, then auto-advance
    errorTimer.current = setTimeout(() => {
      setShowError(false);
      const done = props.onError || props.onEnd;
      if (done) done();
    }, 3000);
  };

  // Safety timeout: if video hasn't loaded within 15 seconds, auto-advance
  React.useEffect(() => {
    if (!isLoading || hasError || reconnecting) return;
    const url = props.file.url || "";
    const isVideo = props.file.fileType === "video" || props.file.fileType === "audio"
      || /\.(mp4|webm|mp3|m4a)$/i.test(url.split("?")[0])
      || url.includes("externalVideos");
    if (!isVideo) return;

    const safetyTimer = setTimeout(() => {
      console.log("Video load timeout, advancing to next:", props.file?.url);
      handleVideoError({ error: "timeout" });
    }, 15000);

    return () => clearTimeout(safetyTimer);
  }, [isLoading, hasError, props.file, reconnecting, attempt]);

  const handleLoad = (data?: { duration?: number }) => {
    if (data?.duration > 0) durationRef.current = data.duration;
    setIsLoading(false);
    UsageHelper.trackStep("first_playback");
    if (resumeAtRef.current > 0) videoRef.current?.seek(resumeAtRef.current);
  };

  // The stream came back by itself while a reconnect was waiting.
  const handleBuffer = (isBuffering: boolean) => {
    if (!isBuffering && reconnecting && errorTimer.current) {
      clearTimeout(errorTimer.current);
      errorTimer.current = null;
      setReconnecting(false);
    }
    setIsLoading(isBuffering);
  };

  const handleProgress = (data: { currentTime: number; seekableDuration?: number }) => {
    // Ignore the moment at the start before the resume seek lands.
    if (data.currentTime >= resumeAtRef.current) {
      positionRef.current = data.currentTime;
      if (data.currentTime > resumeAtRef.current + 5) attemptRef.current = 0;
    } else if (resumeAtRef.current > 0 && data.currentTime > 5) {
      // Rewound by hand.
      resumeAtRef.current = 0;
      positionRef.current = data.currentTime;
    }
    // playableDuration is only how far the stream has buffered, so it is not the video's length.
    props.onProgress?.({ currentTime: data.currentTime, duration: durationRef.current || data.seekableDuration || 0 });
  };

  const getMessageType = (): "image" | "video" => {
    if (props.file.fileType === "video" || props.file.fileType === "audio") return "video";

    const url = props.file.url || "";
    const parts = url.split("?")[0].split(".");
    const ext = parts[parts.length - 1].toLowerCase();
    if (ext === "webm" || ext === "mp4" || url.includes("externalVideos")) {
      return "video";
    }
    return "image";
  };

  const resolvedSource = React.useMemo((): { uri: string; headers?: Record<string, string> } | null => {
    if (props.downloaded) {
      const localPath = decodeURIComponent(CachedData.getFilePath(sourceUrl, props.file.fileType));
      return { uri: "file://" + localPath };
    }
    if (needsRemoteSource) return remoteSource;
    return sourceUrl ? { uri: sourceUrl } : null;
  }, [props.downloaded, sourceUrl, props.file.fileType, needsRemoteSource, remoteSource]);

  const getVideo = () => {
    if (!resolvedSource) return <View style={{ width: DimensionHelper.wp("100%"), height: DimensionHelper.hp("100%") }} />;
    return (<Video
      key={attempt}
      ref={videoRef}
      source={resolvedSource}
      repeat={props.file.loopVideo}
      resizeMode="cover"
      style={{ width: DimensionHelper.wp("100%"), height: DimensionHelper.hp("100%") }}
      paused={internalPaused}
      playInBackground={false}
      playWhenInactive={false}
      onProgress={handleProgress}
      onLoad={handleLoad}
      onBuffer={({ isBuffering }) => handleBuffer(isBuffering)}
      onEnd={props.file.loopVideo ? undefined : props.onEnd}
      onError={handleVideoError}
      controls={false}
      disableFocus={true}
      focusable={false}
    />);
  };

  const getImage = () => {
    if (!resolvedSource) return <View style={{ width: DimensionHelper.wp("100%"), height: DimensionHelper.hp("100%") }} />;
    return (<Image
      key={attempt}
      source={resolvedSource}
      style={{ width: DimensionHelper.wp("100%"), height: DimensionHelper.hp("100%") }}
      onLoad={() => handleLoad()}
      onError={() => handleVideoError({ error: "image load failed" })}
    />);
  };

  const content = React.useMemo(() => {
    return getMessageType() === "video" ? getVideo() : getImage();
  }, [props.file, internalPaused, resolvedSource, attempt, reconnecting]);

  const loadingOverlay = (
    <View style={styles.loadingOverlay}>
      <ActivityIndicator size="large" color={Colors.primary} />
      <Text style={styles.loadingSubtitle}>
        {reconnecting || attempt > 0 ? t("message.reconnecting") : getMessageType() === "video" ? t("message.loadingVideo") : t("message.loadingImage")}
      </Text>
    </View>
  );

  const errorOverlay = (
    <View style={styles.errorOverlay}>
      <Icon name="error-outline" size={48} color={Colors.error} />
      <Text style={styles.errorTitle}>{getMessageType() === "video" ? t("message.videoFailed") : t("message.imageFailed")}</Text>
      <Text style={styles.errorSubtitle}>{t("message.skippingNext")}</Text>
    </View>
  );

  const messageState = hasError ? "error" : (isLoading ? "loading" : "ready");

  return (
    <View style={{ flex: 1 }} testID={`message-${messageState}`}>
      {content}
      {showLoadingOverlay && loadingOverlay}
      {showError && errorOverlay}
    </View>
  );

});

const styles = StyleSheet.create({
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.85)",
    justifyContent: "center",
    alignItems: "center"
  },
  loadingSubtitle: {
    fontSize: 20,
    color: Colors.textLight,
    marginTop: 16
  },
  errorOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.9)",
    justifyContent: "center",
    alignItems: "center"
  },
  errorTitle: {
    fontSize: 28,
    fontWeight: "bold",
    color: Colors.error,
    marginTop: 12
  },
  errorSubtitle: {
    fontSize: 18,
    color: Colors.textLight,
    marginTop: 8
  }
});




