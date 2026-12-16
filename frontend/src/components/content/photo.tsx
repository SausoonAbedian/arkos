"use client";

import Image from "next/image";
import { useText } from "@/components/language/text-provider";
import { textOf, type Block, type PhotoSizes } from "@/lib/content";

const LARGE = 1600;
const SMALL = 640;

export function Photo({ block, photos, sizes, className = "" }: { block: Block; photos: PhotoSizes; sizes: string; className?: string }) {
  const { language } = useText();
  const size = block.photoId ? photos[block.photoId] : undefined;
  if (!block.photoId || !size) return null;
  return (
    <Image
      // The API already keeps each photo in these two sizes.
      loader={({ src, width }) => `${src}/${width <= SMALL ? "small" : "large"}?w=${Math.min(width, LARGE)}`}
      src={`/api/photos/${block.photoId}`}
      alt={textOf(block, language).photoDescription ?? ""}
      width={size.width}
      height={size.height}
      sizes={sizes}
      className={className}
    />
  );
}
