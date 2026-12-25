import {
  BuildingsIcon,
  CalendarBlankIcon,
  FilmSlateIcon,
  HammerIcon,
  HashIcon,
  HourglassMediumIcon,
  MapPinIcon,
  TreeStructureIcon,
  UserIcon,
  type Icon,
} from "@phosphor-icons/react";
import type { WikiKind } from "../../lib/private-reader-wiki";

/** One glyph for each kind of article, wherever a kind is shown. */
export const WIKI_KIND_ICONS: Record<WikiKind, Icon> = {
  person: UserIcon,
  organization: BuildingsIcon,
  project: HammerIcon,
  work: FilmSlateIcon,
  place: MapPinIcon,
  event: CalendarBlankIcon,
  era: HourglassMediumIcon,
  topic: HashIcon,
  system: TreeStructureIcon,
};
