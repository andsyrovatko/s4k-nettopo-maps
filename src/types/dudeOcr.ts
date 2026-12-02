/**
 * TypeScript contracts for The Dude Map OCR backend service.
 * Corresponds to Step 4 JSON Output Contract in docs/plans/dude_ocr_plan.md.
 */

import { Device, EquipmentShape, EquipmentType, LinkSpeed, MediumType } from '../types';

export interface RecognizedNode {
  tempId: string;
  label: string;
  rawOcrText?: string;
  ocrConfidence?: number;
  deviceId?: string;
  matchedDevice?: Device;
  isConfirmed?: boolean;
  suggestedDevices?: Device[];
  x: number;
  y: number;
  shape: EquipmentShape;
  type: EquipmentType;
  icon?: string;
  detectedColor: string;
  status?: 'up' | 'down' | 'gray';
  alias?: string;
  model?: string;
  spec?: string;
  bbox: { x: number; y: number; w: number; h: number };
}

export interface RecognizedNote {
  tempId: string;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  bgColor: string;
  textColor: string;
  fontSize: number;
  textAlign?: 'left' | 'center' | 'right';
  bbox: { x: number; y: number; w: number; h: number };
}

export interface RecognizedLink {
  fromTempId: string;
  toTempId: string;
  fromNodeIdx: number;
  toNodeIdx: number;
  fromPort?: string;
  toPort?: string;
  speed: LinkSpeed;
  lacpCount: number;
  medium: MediumType;
  customStyle?: 'solid' | 'dashed';
}

export interface RecognitionResult {
  suggestedName: string;
  suggestedCategoryId?: string;
  nodes: RecognizedNode[];
  notes: RecognizedNote[];
  links: RecognizedLink[];
  imageWidth: number;
  imageHeight: number;
  previewUrl?: string;
}

export interface DudeOcrBBox {
  x: number;
  y: number;
  width: number;
  height: number;
  center_x: number;
  center_y: number;
}

export interface DudeOcrCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DudeOcrResult {
  raw_text: string;
  building_alias?: string | null;
  clean_system_name: string;
  canonical_normalized: string;
  ocr_confidence: number;
}

export interface DudeDbCandidate {
  switch_id: string;
  switch_name: string;
  score: number;
}

export type DudeMatchStatus = 'auto_matched' | 'suggested' | 'fallback_raw_ocr';

export interface DudeDbMatch {
  matched_switch_id: string | null;
  db_switch_name: string | null;
  matched_name: string;
  match_status: DudeMatchStatus;
  confidence_score: number;
  is_fallback_name: boolean;
  candidates: DudeDbCandidate[];
}

export interface DudeDetectedHost {
  temp_id: string;
  type: 'host' | 'cloud';
  status: 'up' | 'down' | 'gray';
  bbox: DudeOcrBBox;
  ocr_crop?: DudeOcrCrop;
  ocr_result: DudeOcrResult;
  db_match: DudeDbMatch;
}

export interface DudeMapMetadata {
  image_width: number;
  image_height: number;
  detected_hosts_count: number;
  auto_matched_count: number;
  unmatched_fallback_count: number;
}

export interface DudeOcrResponse {
  map_metadata: DudeMapMetadata;
  hosts: DudeDetectedHost[];
}

/**
 * Adapter converting backend DudeOcrResponse into front-end RecognitionResult.
 * This replaces the heavy client-side OCR analysis with the high-precision backend result.
 */
export function mapDudeOcrResponseToRecognitionResult(
  response: DudeOcrResponse,
  baseMapName: string,
  devices: Device[],
  notes: RecognizedNote[] = [],
  links: RecognizedLink[] = []
): RecognitionResult {
  const deviceMap = new Map<string, Device>();
  for (const d of devices) {
    deviceMap.set(d.id, d);
    deviceMap.set(d.name.toLowerCase(), d);
  }

  const nodes: RecognizedNode[] = response.hosts.map((host) => {
    const isAutoMatched = host.db_match.match_status === 'auto_matched';
    
    // Find device in available devices pool by id or name
    let matchedDev: Device | undefined = undefined;
    if (host.db_match.matched_switch_id) {
      matchedDev = deviceMap.get(host.db_match.matched_switch_id);
    }
    if (!matchedDev && host.db_match.matched_name) {
      matchedDev = deviceMap.get(host.db_match.matched_name.toLowerCase());
    }
    if (!matchedDev && host.db_match.db_switch_name) {
      matchedDev = deviceMap.get(host.db_match.db_switch_name.toLowerCase());
    }
    if (!matchedDev && host.ocr_result.clean_system_name) {
      matchedDev = deviceMap.get(host.ocr_result.clean_system_name.toLowerCase());
    }

    const suggestedDevices: Device[] = host.db_match.candidates
      .map((c) => deviceMap.get(c.switch_id) || deviceMap.get(c.switch_name.toLowerCase()))
      .filter((d): d is Device => Boolean(d));

    const detectedColor = host.status === 'up' 
      ? '#22c55e' 
      : host.status === 'down' 
      ? '#ef4444' 
      : '#6b7280';

    // The Dude switch hosts are oval pill containers
    const shape: EquipmentShape = host.type === 'cloud' ? 'cloud' : 'oval';
    const equipType: EquipmentType = host.status === 'gray' ? 'unmanaged_switch' : 'switch';

    return {
      tempId: host.temp_id,
      label: matchedDev?.name || host.db_match.matched_name || host.ocr_result.clean_system_name || host.ocr_result.raw_text,
      rawOcrText: host.ocr_result.raw_text,
      ocrConfidence: host.db_match.confidence_score,
      deviceId: matchedDev?.id,
      matchedDevice: matchedDev,
      isConfirmed: isAutoMatched,
      suggestedDevices,
      x: host.bbox.center_x,
      y: host.bbox.center_y,
      shape,
      type: equipType,
      detectedColor,
      status: host.status,
      alias: host.ocr_result.building_alias || undefined,
      bbox: {
        x: host.bbox.x,
        y: host.bbox.y,
        w: host.bbox.width,
        h: host.bbox.height,
      },
    };
  });

  return {
    suggestedName: baseMapName,
    nodes,
    notes,
    links,
    imageWidth: response.map_metadata.image_width,
    imageHeight: response.map_metadata.image_height,
  };
}
