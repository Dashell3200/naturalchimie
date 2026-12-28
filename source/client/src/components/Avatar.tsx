import { avatarUrl, type Frame } from "@naturalchimie/common/avatarParts.ts";

export const Avatar = ({ face, frame, alt }: { face: string; frame: Frame; alt: string }) => (
  <img className={`avatar ${frame}`} src={avatarUrl(face, frame)} alt={alt} />
);
