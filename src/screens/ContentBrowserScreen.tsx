import React, { useEffect } from "react";
import {
  ActivityIndicator,
  Image,
  View,
  FlatList,
  TouchableHighlight,
  BackHandler,
  Text
} from "react-native";
import { useTranslation } from "react-i18next";
import Icon from "react-native-vector-icons/MaterialIcons";
import { SvgUri } from "react-native-svg";
import { DimensionHelper } from "../helpers/DimensionHelper";
import {
  ContentItem,
  ContentFolder,
  ContentFile,
  isContentFolder,
  isContentFile
} from "../interfaces";
import { Styles, CachedData, ProviderAuthHelper, ProviderSettingsHelper, ProviderReach, DownloadIndex, AnnouncementsHelper, Colors, Typography } from "../helpers";
import { CantConnect, MenuHeader, SkeletonCard, EmptyState, SectionTutorial } from "../components";
import { getProvider } from "../providers";

const toMessageFile = (f: ContentFile) => ({
  id: f.id,
  name: f.title,
  url: f.url,
  fileType: f.mediaType,
  loop: f.loop,
  loopVideo: f.loopVideo,
  seconds: f.seconds,
  image: f.thumbnail
});

type Props = {
  navigateTo(page: string, data?: any): void;
  sidebarState: (state: boolean) => void;
  sidebarExpanded?: boolean;
  providerId: string;
  /** Navigation stack of folders (empty = root level) */
  folderStack?: ContentFolder[];
  /** Folder-picker mode: choosing a folder with files sets it as the announcements folder */
  pickAnnouncements?: boolean;
};

export const ContentBrowserScreen = (props: Props) => {
  const { t } = useTranslation();
  const [items, setItems] = React.useState<ContentItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [fetching, setFetching] = React.useState(false);
  const [focusedItemId, setFocusedItemId] = React.useState<string | null>(null);
  const [connectionExpired, setConnectionExpired] = React.useState(false);
  // Set when the provider could not be reached; `folder` is the tile that was being opened, if any.
  const [cantConnect, setCantConnect] = React.useState<{ folder?: ContentFolder } | null>(null);
  const cantConnectRef = React.useRef(cantConnect);
  cantConnectRef.current = cantConnect;
  const initialFocusSet = React.useRef(false);
  const focusedIndexRef = React.useRef<number>(0);
  const listRef = React.useRef<FlatList>(null);
  const requestVersionRef = React.useRef(0);

  const provider = getProvider(props.providerId);
  const folderStack = props.folderStack || [];
  const currentFolder = folderStack.length > 0 ? folderStack[folderStack.length - 1] : null;

  const screenKey = `contentBrowser_${props.providerId}_${currentFolder?.id || "root"}`;

  const styles: any = {
    list: {
      flex: 1,
      marginHorizontal: "auto",
      width: "100%",
      paddingHorizontal: DimensionHelper.wp("1%")
    },
    item: {
      flex: 1,
      maxWidth: "33%",
      alignItems: "center",
      padding: 10,
      borderRadius: 12
    }
  };

  // ProviderAuthHelper forgets the stored auth only when the server refused the renewal for good.
  const pairingLost = async (auth: unknown) => !!provider?.requiresAuth && !auth && !(await ProviderAuthHelper.getAuth(props.providerId));

  const pairAgain = () => {
    const authTypes = provider?.authTypes || [];
    const providerId = props.providerId;
    if (authTypes.includes("device_flow")) props.navigateTo("providerDeviceAuth", { providerId });
    else if (authTypes.includes("oauth_pkce")) props.navigateTo("providerOAuth", { providerId });
    else if (authTypes.includes("form_login")) props.navigateTo("providerFormLogin", { providerId });
    else props.navigateTo("providers");
  };

  const loadData = async () => {
    if (!provider) {
      console.error(`Provider ${props.providerId} not found`);
      setLoading(false);
      return;
    }

    if (!props.pickAnnouncements && !ProviderSettingsHelper.getLibraryEnabledSync(props.providerId)) {
      props.navigateTo("providers");
      return;
    }

    const version = ++requestVersionRef.current;
    setLoading(true);
    setCantConnect(null);

    const { result, unreachable } = await ProviderReach.watch(async () => {
      const auth = await ProviderAuthHelper.refreshIfNeeded(props.providerId);
      if (await pairingLost(auth)) return "expired" as const;
      return provider.browse(currentFolder?.path ?? null, auth);
    });
    if (version !== requestVersionRef.current) return;
    if (result === "expired") {
      setConnectionExpired(true);
      setLoading(false);
      return;
    }
    if (unreachable) setCantConnect({});
    const data = result || [];

    // Go's Small Group guides are text-only — nothing to present on a TV
    setItems(props.providerId === "gocurriculum" ? data.filter(i => i.id !== "small-group") : data);
    setLoading(false);
    // Allow sidebar to expand via focus now that content is loaded
    CachedData.preventSidebarExpand = false;
  };

  const pickAnnouncementsFolder = async (folder: ContentFolder) => {
    setFetching(true);
    await AnnouncementsHelper.setFolder(props.providerId, folder);
    props.navigateTo("providerSettings", { providerId: props.providerId });
  };

  // The provider can't be reached, but this lesson may already be on the TV.
  const openDownloaded = async (folder: ContentFolder): Promise<boolean> => {
    const downloadKey = DownloadIndex.generateKey("provider", { providerId: props.providerId, title: folder.path || folder.title });
    const entry = (await DownloadIndex.getVerifiedEntries()).find(e => e.downloadKey === downloadKey);
    if (!entry) return false;
    CachedData.messageFiles = entry.messageFiles;
    props.navigateTo("providerDownload", { providerId: props.providerId, coverImage: folder.thumbnail, title: folder.title, startIndex: 0, folderStack: [...folderStack, folder] });
    return true;
  };

  const retryConnection = () => {
    const folder = cantConnect?.folder;
    setCantConnect(null);
    if (folder) handleSelectFolder(folder);
    else loadData();
  };

  const handleSelectFolder = async (folder: ContentFolder) => {
    if (!provider || fetching) return;

    const version = ++requestVersionRef.current;
    setFetching(true);

    try {
      if (props.pickAnnouncements && folder.isLeaf) {
        await pickAnnouncementsFolder(folder);
        return;
      }

      const { result, unreachable } = await ProviderReach.watch(async () => {
        const auth = await ProviderAuthHelper.refreshIfNeeded(props.providerId);
        if (await pairingLost(auth)) return "expired" as const;
        if (folder.isLeaf) return provider.getPlaylist ? provider.getPlaylist(folder.path, auth) : null;
        return provider.browse(folder.path, auth);
      });
      if (version !== requestVersionRef.current) return;
      if (result === "expired") {
        setConnectionExpired(true);
        return;
      }
      if (unreachable) {
        if (props.pickAnnouncements || !(await openDownloaded(folder))) setCantConnect({ folder });
        return;
      }

      if (folder.isLeaf) {
        const files = result as ContentFile[] | null;
        console.log(`[ContentBrowser] handleSelectFolder: leaf folder "${folder.title}" path=${folder.path} returned ${files ? files.length + " files" : "null"}`);

        if (files && files.length > 0) {
          CachedData.messageFiles = files.map(toMessageFile);

          props.navigateTo("providerDownload", {
            providerId: props.providerId,
            coverImage: folder.thumbnail,
            title: folder.title,
            startIndex: 0,
            folderStack: [...folderStack, folder]
          });
        } else {
          console.warn(`[ContentBrowser] handleSelectFolder: no files for leaf "${folder.title}" — showing empty state`);
          props.navigateTo("contentBrowser", {
            providerId: props.providerId,
            folderStack: [...folderStack, folder],
            pickAnnouncements: props.pickAnnouncements
          });
        }
        return;
      }

      const contents: ContentItem[] = result || [];
      const files = contents.filter((item): item is ContentFile => item.type === "file");

      if (files.length > 0 && props.pickAnnouncements) {
        await pickAnnouncementsFolder(folder);
      } else if (files.length > 0) {
        CachedData.messageFiles = files.map(toMessageFile);

        props.navigateTo("providerDownload", {
          providerId: props.providerId,
          coverImage: folder.thumbnail,
          title: folder.title,
          startIndex: 0,
          folderStack: [...folderStack, folder]
        });
      } else {
        props.navigateTo("contentBrowser", {
          providerId: props.providerId,
          folderStack: [...folderStack, folder],
          pickAnnouncements: props.pickAnnouncements
        });
      }
    } finally {
      setFetching(false);
    }
  };

  const handleSelectFile = (file: ContentFile) => {
    if (props.pickAnnouncements) {
      if (currentFolder && !fetching) pickAnnouncementsFolder(currentFolder);
      return;
    }

    const files = items.filter((item): item is ContentFile => item.type === "file");

    CachedData.messageFiles = files.map(toMessageFile);

    const startIndex = files.findIndex(f => f.id === file.id);

    props.navigateTo("providerDownload", {
      providerId: props.providerId,
      coverImage: file.thumbnail || currentFolder?.thumbnail,
      title: currentFolder?.title || file.title,
      startIndex: startIndex >= 0 ? startIndex : 0,
      folderStack
    });
  };

  const _handleSelect = (item: ContentItem) => {
    if (isContentFolder(item)) {
      handleSelectFolder(item);
    } else if (isContentFile(item)) {
      handleSelectFile(item);
    }
  };

  const getFolderCard = (folder: ContentFolder, index: number) => {
    const savedIndex = CachedData.savedFocusIndex(screenKey, items.length);
    const shouldFocus = !props.sidebarExpanded && !initialFocusSet.current
      && (savedIndex !== undefined ? index === savedIndex : index === 0);
    const folderImage = folder.thumbnail || currentFolder?.thumbnail || provider?.logos.dark;
    const isLogoFallback = !folder.thumbnail && !currentFolder?.thumbnail;
    const isSvg = folderImage?.toLowerCase().endsWith(".svg");
    const isFocused = focusedItemId === folder.id;

    return (
      <TouchableHighlight
        testID={`cb-folder-${folder.id}${isFocused ? "-focused" : ""}`}
        style={{
          ...styles.item,
          ...(isFocused ? {
            borderWidth: 2,
            borderColor: Colors.primary,
            transform: [{ scale: 1.03 }]
          } : { borderWidth: 2, borderColor: "transparent" })
        }}
        underlayColor={Colors.pressedBackground}
        onPress={() => { CachedData.lastFocusedIndex[screenKey] = index; handleSelectFolder(folder); }}
        onFocus={() => { initialFocusSet.current = true; focusedIndexRef.current = index; CachedData.lastFocusedIndex[screenKey] = index; setFocusedItemId(folder.id); }}
        onBlur={() => { setFocusedItemId(prev => prev === folder.id ? null : prev); }}
        hasTVPreferredFocus={shouldFocus}>
        <View style={{ width: "100%" }}>
          {folderImage ? (
            isSvg ? (
              <View style={{
                height: DimensionHelper.hp("25%"),
                width: "100%",
                borderRadius: 12,
                justifyContent: "center",
                alignItems: "center",
                backgroundColor: Colors.surface
              }}>
                <SvgUri uri={folderImage} width="60%" height="60%" />
              </View>
            ) : isLogoFallback ? (
              <View style={{
                height: DimensionHelper.hp("25%"),
                width: "100%",
                borderRadius: 12,
                justifyContent: "center",
                alignItems: "center",
                backgroundColor: Colors.surface
              }}>
                <Image
                  style={{
                    height: "80%",
                    width: "80%"
                  }}
                  resizeMode="contain"
                  source={{ uri: folderImage }}
                />
              </View>
            ) : (
              <Image
                style={{
                  height: DimensionHelper.hp("25%"),
                  width: "100%",
                  borderRadius: 12,
                  backgroundColor: Colors.surface
                }}
                resizeMode="contain"
                source={{ uri: folderImage }}
              />
            )
          ) : (
            <View
              style={{
                height: DimensionHelper.hp("25%"),
                width: "100%",
                borderRadius: 12,
                justifyContent: "center",
                alignItems: "center",
                backgroundColor: Colors.surface,
                borderWidth: 1,
                borderColor: Colors.borderSubtle
              }}>
              <Icon
                name="folder"
                size={DimensionHelper.wp("8%")}
                color="rgba(255,255,255,0.4)"
              />
              <Text
                style={{
                  color: "rgba(255,255,255,0.7)",
                  fontSize: DimensionHelper.wp("1.5%"),
                  textAlign: "center",
                  paddingHorizontal: 12,
                  marginTop: DimensionHelper.hp("1.5%")
                }}
                numberOfLines={2}
                ellipsizeMode="tail">
                {folder.title}
              </Text>
            </View>
          )}
          {folderImage && (
            <Text
              style={{
                color: "#fff",
                fontSize: DimensionHelper.wp("1.2%"),
                marginTop: DimensionHelper.hp("1%"),
                textAlign: "center"
              }}
              numberOfLines={2}>
              {folder.title}
            </Text>
          )}
        </View>
      </TouchableHighlight>
    );
  };

  const getFileCard = (file: ContentFile, index: number) => {
    const isVideo = file.mediaType === "video";
    const savedIndex = CachedData.savedFocusIndex(screenKey, items.length);
    const shouldFocus = !props.sidebarExpanded && !initialFocusSet.current
      && (savedIndex !== undefined ? index === savedIndex : index === 0);
    const isFocused = focusedItemId === file.id;

    return (
      <TouchableHighlight
        testID={`cb-file-${file.id}${isFocused ? "-focused" : ""}`}
        style={{
          ...styles.item,
          ...(isFocused ? {
            borderWidth: 2,
            borderColor: Colors.primary,
            transform: [{ scale: 1.03 }]
          } : { borderWidth: 2, borderColor: "transparent" })
        }}
        underlayColor={Colors.pressedBackground}
        onPress={() => { CachedData.lastFocusedIndex[screenKey] = index; handleSelectFile(file); }}
        onFocus={() => { initialFocusSet.current = true; focusedIndexRef.current = index; CachedData.lastFocusedIndex[screenKey] = index; setFocusedItemId(file.id); }}
        onBlur={() => { setFocusedItemId(prev => prev === file.id ? null : prev); }}
        hasTVPreferredFocus={shouldFocus}>
        <View style={{ width: "100%" }}>
          <View style={{ position: "relative" }}>
            {file.thumbnail ? (
              <Image
                style={{
                  height: DimensionHelper.hp("25%"),
                  width: "100%",
                  borderRadius: 12,
                  backgroundColor: Colors.surface
                }}
                resizeMode="contain"
                source={{ uri: file.thumbnail }}
              />
            ) : (
              <View
                style={{
                  height: DimensionHelper.hp("25%"),
                  width: "100%",
                  borderRadius: 12,
                  backgroundColor: Colors.backgroundCard,
                  justifyContent: "center",
                  alignItems: "center"
                }}>
                <Icon
                  name={isVideo ? "play-circle-outline" : "image"}
                  size={DimensionHelper.wp("4%")}
                  color="rgba(255,255,255,0.5)"
                />
              </View>
            )}
            {isVideo && file.thumbnail && (
              <View
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                  justifyContent: "center",
                  alignItems: "center"
                }}>
                <View
                  style={{
                    backgroundColor: "rgba(0,0,0,0.5)",
                    borderRadius: 30,
                    padding: 8
                  }}>
                  <Icon
                    name="play-arrow"
                    size={DimensionHelper.wp("3%")}
                    color="#fff"
                  />
                </View>
              </View>
            )}
          </View>
          <Text
            style={{
              color: "#fff",
              fontSize: Typography.labelMedium,
              marginTop: DimensionHelper.hp("1%"),
              textAlign: "center"
            }}
            numberOfLines={2}
            ellipsizeMode="tail">
            {file.title}
          </Text>
          <Text
            style={{
              color: "rgba(255,255,255,0.5)",
              fontSize: Typography.labelSmall,
              textAlign: "center"
            }}>
            {isVideo ? t("contentBrowser.fileType.video") : t("contentBrowser.fileType.image")}
          </Text>
        </View>
      </TouchableHighlight>
    );
  };

  const getCard = (data: { item: ContentItem; index: number }) => {
    const item = data.item;
    if (isContentFolder(item)) {
      return getFolderCard(item, data.index);
    } else {
      return getFileCard(item as ContentFile, data.index);
    }
  };

  const getCards = () => {
    if (loading) {
      const skeletonData = Array.from({ length: 6 }, (_, i) => ({ id: `skeleton-${i}` }));
      return (
        <View style={styles.list}>
          <FlatList
            data={skeletonData}
            numColumns={3}
            // Must match the real list below: React reuses this native list, and flipping the flag on it drops every tile.
            removeClippedSubviews={false}
            keyExtractor={item => item.id}
            renderItem={() => (
              <View style={{ ...styles.item, padding: 10 }}>
                <SkeletonCard width="100%" height={DimensionHelper.hp("25%")} />
              </View>
            )}
          />
        </View>
      );
    }

    if (connectionExpired) {
      return (
        <View style={{ flex: 1 }}>
          <EmptyState icon="link-off" message={t("contentBrowser.connectionExpired", { name: provider?.name })} subMessage={t("contentBrowser.connectionExpiredHelp")} />
          <View style={{ alignItems: "center", paddingBottom: DimensionHelper.hp("8%") }}>
            <TouchableHighlight
              onPress={pairAgain}
              underlayColor={Colors.pressedBackground}
              hasTVPreferredFocus={true}
              style={{ backgroundColor: Colors.primary, paddingVertical: DimensionHelper.hp("2%"), paddingHorizontal: DimensionHelper.wp("5%"), borderRadius: 8 }}>
              <Text style={{ color: Colors.textPrimary, fontSize: DimensionHelper.wp("2%"), fontWeight: "600" }}>{t("contentBrowser.pairAgain")}</Text>
            </TouchableHighlight>
          </View>
        </View>
      );
    }

    if (cantConnect) return <CantConnect name={provider?.name} onRetry={retryConnection} onOpenDownloads={() => props.navigateTo("downloads")} />;

    if (items.length === 0) {
      return <EmptyState icon="folder-open" message={t("contentBrowser.noContent")} subMessage={t("contentBrowser.tryDifferentFolder")} />;
    }

    const savedIndex = CachedData.savedFocusIndex(screenKey, items.length);
    // FlatList initialScrollIndex works on rows, so divide by numColumns
    const initialRow = savedIndex !== undefined ? Math.floor(savedIndex / 3) : undefined;

    return (
      <View style={styles.list}>
        <FlatList
          ref={listRef}
          data={items}
          numColumns={3}
          renderItem={getCard}
          keyExtractor={item => item.id}
          initialScrollIndex={initialRow}
          // Android's subview clipping crashes ("Invalid clipping state") when the list scrolls past its end.
          removeClippedSubviews={false}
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
    if (cantConnectRef.current?.folder) {
      // Opening a folder failed; the list it is in is still loaded.
      initialFocusSet.current = false;
      setCantConnect(null);
      return;
    }
    if (folderStack.length > 0) {
      // Go up one level
      props.navigateTo("contentBrowser", {
        providerId: props.providerId,
        folderStack: folderStack.slice(0, -1),
        pickAnnouncements: props.pickAnnouncements
      });
    } else if (props.pickAnnouncements) {
      props.navigateTo("providerSettings", { providerId: props.providerId });
    } else {
      // At root level, expand sidebar
      props.sidebarState(true);
    }
  };

  const init = () => {
    if (!props.pickAnnouncements) CachedData.activeProvider = props.providerId;
    initialFocusSet.current = false;
    CachedData.preventSidebarExpand = true;
    props.sidebarState(false);
    loadData();
    const backHandler = BackHandler.addEventListener("hardwareBackPress", () => {
      handleBack();
      return true;
    });
    return () => backHandler.remove();
  };

  useEffect(init, [currentFolder?.id, props.providerId]);

  let headerText = provider?.name || t("contentBrowser.header");
  if (currentFolder) {
    headerText = currentFolder.title;
  }
  if (props.pickAnnouncements) headerText = t("contentBrowser.pickAnnouncements");

  const breadcrumbs = [provider?.name || t("contentBrowser.header"), ...folderStack.map(f => f.title)];

  return (
    <View style={{ ...Styles.menuScreen }} testID={`content-browser-root-${currentFolder?.id || "root"}`}>
      <MenuHeader headerText={headerText} />
      {folderStack.length > 0 && (
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            paddingHorizontal: DimensionHelper.wp("2.5%"),
            paddingVertical: DimensionHelper.hp("1%"),
            backgroundColor: Colors.surfaceDark
          }}>
          {breadcrumbs.map((crumb, idx) => {
            const isLast = idx === breadcrumbs.length - 1;
            return (
              <View key={`${crumb}-${idx}`} style={{ flexDirection: "row", alignItems: "center" }}>
                <Text
                  numberOfLines={1}
                  style={{
                    color: isLast ? Colors.textPrimary : Colors.textSubtle,
                    fontSize: Typography.labelLarge,
                    fontWeight: isLast ? "600" : "400"
                  }}>
                  {crumb}
                </Text>
                {!isLast && (
                  <Text
                    style={{
                      color: Colors.textDimmed,
                      fontSize: Typography.labelLarge,
                      marginHorizontal: DimensionHelper.wp("0.6%")
                    }}>
                    ›
                  </Text>
                )}
              </View>
            );
          })}
        </View>
      )}
      <View style={{ ...Styles.menuWrapper, flex: 90 }}>{getCards()}</View>
      <SectionTutorial section="contentBrowser" visible={!props.pickAnnouncements && !props.sidebarExpanded} />
      {fetching && (
        <View
          testID="cb-fetching-overlay"
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: "rgba(0,0,0,0.65)",
            justifyContent: "center",
            alignItems: "center",
            zIndex: 10
          }}>
          <ActivityIndicator size="large" color={Colors.primary} />
          <Text style={{ color: Colors.textPrimary, fontSize: Typography.bodySmall, marginTop: DimensionHelper.hp("2%") }}>
            {t("contentBrowser.loadingContent")}
          </Text>
        </View>
      )}
    </View>
  );
};
