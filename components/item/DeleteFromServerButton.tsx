import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Pressable } from "react-native";
import { HeaderIcon } from "@/components/common/HeaderIcon";
import { useDeleteFromServer } from "@/hooks/useDeleteFromServer";

/** Phone only: a remote makes too easy a press for something with no way back. */
export const DeleteFromServerButton: React.FC<{ item: BaseItemDto }> = ({
  item,
}) => {
  const { t } = useTranslation();
  const { canDelete, busy, ask } = useDeleteFromServer(item);
  if (!canDelete) return null;
  return (
    <Pressable
      onPress={ask}
      disabled={busy}
      hitSlop={8}
      accessibilityRole='button'
      accessibilityLabel={t("server_delete.button")}
      className='pl-4'
    >
      {busy ? (
        <ActivityIndicator color='white' />
      ) : (
        <HeaderIcon name='delete' />
      )}
    </Pressable>
  );
};
