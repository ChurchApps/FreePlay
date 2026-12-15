import React, { useEffect } from "react";
import { Alert, Image, View, Text, FlatList, TouchableHighlight, BackHandler } from "react-native";
import { useTranslation } from "react-i18next";
import Icon from "react-native-vector-icons/MaterialIcons";
import { DimensionHelper } from "../helpers/DimensionHelper";
import { DownloadedItemInterface } from "../interfaces";
import { CachedData, Styles, Colors, DownloadIndex, StorageManager, Utilities } from "../helpers";
import { MenuHeader, EmptyState, SkeletonCard, SectionTutorial } from "../components";

type Props = {
  navigateTo(page: string, data?: any): void;
  sidebarState: (state: boolean) => void;
  sidebarExpanded?: boolean;
};

export const DownloadsScreen = (props: Props) => {
  const { t } = useTranslation();
  const [downloads, setDownloads] = React.useState<DownloadedItemInterface[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [focusedKey, setFocusedKey] = React.useState<string | null>(null);
  const initialFocusSet = React.useRef(false);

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

  const loadData = () => {
    setLoading(true);
    DownloadIndex.getVerifiedEntries(true).then(entries => {
      setDownloads(entries);
      setLoading(false);
    }).catch(() => {
      setLoading(false);
    });
  };

  const handleSelect = (entry: DownloadedItemInterface) => {
    CachedData.messageFiles = entry.messageFiles;
    CachedData.setAsyncStorage("messageFiles", entry.messageFiles);
    StorageManager.touchEntry(entry.downloadKey);
    Utilities.trackCurriculum(entry.providerId, "player");
    props.navigateTo("player", { downloadedLesson: true });
  };

  const handleDelete = async (entry: DownloadedItemInterface) => {
    await DownloadIndex.deleteFiles(entry);
    await DownloadIndex.removeEntry(entry.downloadKey);
    setDownloads(prev => prev.filter(d => d.downloadKey !== entry.downloadKey));
  };

  const confirmDelete = (entry: DownloadedItemInterface) => {
    Alert.alert(t("downloads.deleteConfirmTitle", { name: entry.title || t("downloads.header") }), t("downloads.deleteConfirmMessage"), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("downloads.delete"), style: "destructive", onPress: () => { handleDelete(entry); } }
    ]);
  };

  const getCard = (data: any) => {
    const entry = data.item as DownloadedItemInterface;
    const isFocused = focusedKey === entry.downloadKey;

    return (
      <TouchableHighlight
        style={{ ...styles.item }}
        underlayColor={Colors.pressedBackground}
        onPress={() => { handleSelect(entry); }}
        onFocus={() => { initialFocusSet.current = true; setFocusedKey(entry.downloadKey); }}
        onBlur={() => setFocusedKey(null)}
        hasTVPreferredFocus={!props.sidebarExpanded && data.index === 0 && !initialFocusSet.current}
        onLongPress={() => { confirmDelete(entry); }}
      >
        <View style={{
          width: "100%",
          borderRadius: 12,
          overflow: "hidden",
          borderWidth: 2,
          borderColor: isFocused ? Colors.primary : "transparent",
          transform: isFocused ? [{ scale: 1.03 }] : [{ scale: 1 }]
        }}>
          {entry.image ? (
            <Image
              style={{ height: DimensionHelper.hp("25%"), width: "100%", borderTopLeftRadius: 10, borderTopRightRadius: 10, backgroundColor: Colors.surface }}
              resizeMode="contain"
              source={{ uri: entry.image }}
            />
          ) : (
            <View style={{ height: DimensionHelper.hp("25%"), width: "100%", borderTopLeftRadius: 10, borderTopRightRadius: 10, backgroundColor: Colors.backgroundCard, justifyContent: "center", alignItems: "center" }}>
              <Icon name="file-download" size={DimensionHelper.wp("4%")} color={Colors.textLight} />
            </View>
          )}
          <View style={{ padding: 8, backgroundColor: Colors.backgroundCard }}>
            {entry.title ? <Text style={{ ...Styles.smallWhiteText }} numberOfLines={1}>{entry.title}</Text> : null}
            {entry.description ? <Text style={{ ...Styles.smallerWhiteText, color: Colors.textLight }} numberOfLines={1}>{entry.description}</Text> : null}
          </View>
          {isFocused && (
            // Not a focus target: a remote cannot move onto something inside the focused card, so this points at
            // hold-OK (the card's onLongPress). Touch and pointer taps still work and use the same confirmation.
            <View
              style={{ position: "absolute", top: 6, right: 6, flexDirection: "row", alignItems: "center", backgroundColor: "rgba(0,0,0,0.6)", borderRadius: 16, paddingVertical: 4, paddingHorizontal: 8 }}
              onStartShouldSetResponder={() => true}
              onResponderRelease={() => { confirmDelete(entry); }}
            >
              <Icon name="delete" size={DimensionHelper.wp("1.5%")} color="#fff" />
              <Text style={{ ...Styles.smallerWhiteText, marginLeft: 4 }}>{t("downloads.holdToDelete")}</Text>
            </View>
          )}
        </View>
      </TouchableHighlight>
    );
  };

  const getCards = () => {
    if (loading) {
      const skeletonData = Array.from({ length: 6 }, (_, i) => ({ id: `skeleton-${i}` }));
      return (
        <View style={styles.list}>
          <FlatList data={skeletonData} numColumns={3} keyExtractor={item => item.id} renderItem={() => (
            <View style={{ ...styles.item, padding: 10 }}>
              <SkeletonCard width="100%" height={DimensionHelper.hp("33%")} />
            </View>
          )} />
        </View>
      );
    }
    if (downloads.length === 0) return <EmptyState icon="file-download" message={t("downloads.noDownloads")} />;
    return (
      <View style={styles.list}>
        <FlatList
          data={downloads}
          numColumns={3}
          renderItem={getCard}
          keyExtractor={(item) => item.downloadKey}
        />
      </View>
    );
  };

  const handleBack = () => {
    props.navigateTo("settings");
  };

  const init = () => {
    loadData();
    const backHandler = BackHandler.addEventListener("hardwareBackPress", () => { handleBack(); return true; });
    return () => backHandler.remove();
  };

  useEffect(init, []);

  return (
    <View style={{ ...Styles.menuScreen }} testID="downloads-root">
      <MenuHeader headerText={t("downloads.header")} />
      <View style={{ ...Styles.menuWrapper, flex: 90 }}>
        {getCards()}
      </View>
      <SectionTutorial section="downloads" visible={!props.sidebarExpanded} />
    </View>
  );
};
