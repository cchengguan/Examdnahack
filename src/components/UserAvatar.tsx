"use client";

import { useState } from "react";

const AVATAR_TONES = [
  "avatar-green",
  "avatar-coral",
  "avatar-blue",
  "avatar-lavender",
  "avatar-yellow",
] as const;

function getToneForName(seed: string) {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

export function getInitials(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "S"
  );
}

type UserAvatarProps = {
  name: string;
  avatarUrl?: string | null;
  size?: "sm" | "md" | "lg";
  className?: string;
};

export default function UserAvatar({
  name,
  avatarUrl,
  size = "md",
  className = "",
}: UserAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const sizeClass =
    size === "sm"
      ? "avatar-small"
      : size === "lg"
        ? "avatar-large"
        : "";

  if (avatarUrl && !imgFailed) {
    return (
      <span className={`avatar avatar-photo ${sizeClass} ${className}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={avatarUrl}
          alt={`${name} profile picture`}
          onError={() => setImgFailed(true)}
        />
      </span>
    );
  }

  const tone = getToneForName(name || "ExamDNA");
  return (
    <span
      className={`avatar ${tone} ${sizeClass} ${className}`}
      aria-hidden="true"
    >
      {getInitials(name)}
    </span>
  );
}
