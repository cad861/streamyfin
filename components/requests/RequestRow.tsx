import type { PropsWithChildren } from "react";
import { View } from "react-native";
import { Image } from "@/components/common/ServerImage";
import { Text } from "@/components/common/Text";

const POSTER = { width: 64, height: 96, borderRadius: 8 } as const;

/** A row of the Requests page: the poster, the title, and where it stands. */
export const RequestRow: React.FC<
  PropsWithChildren<{
    title?: string;
    year?: string | number;
    posterSrc: string;
  }>
> = ({ title, year, posterSrc, children }) => (
  <View className='flex-row bg-surface rounded-xl p-3 mb-3'>
    <Image
      source={{ uri: posterSrc }}
      cachePolicy='memory-disk'
      contentFit='cover'
      style={POSTER}
    />
    <View className='flex-1 pl-3 justify-center'>
      <Text numberOfLines={1} className='font-bold text-base'>
        {title}
        {!!year && (
          <Text className='text-foreground-muted font-normal'>{`  ${year}`}</Text>
        )}
      </Text>
      {children}
    </View>
  </View>
);

/** The row while its title loads, at its size, so the list does not jump. */
export const RequestRowPlaceholder: React.FC = () => (
  <View
    className='bg-surface rounded-xl mb-3'
    style={{ height: POSTER.height + 24 }}
  />
);
