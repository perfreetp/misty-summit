// 候选区定义（示例国土/海外测控候选带，可在参数面板增删）
import type { CandidateZone } from './types';

export const DEFAULT_ZONES: CandidateZone[] = [
  { id: 'z-west', name: '西部候选带', minLat: 28, maxLat: 45, minLon: 75, maxLon: 98 },
  { id: 'z-north', name: '北方候选带', minLat: 38, maxLat: 48, minLon: 95, maxLon: 122 },
  { id: 'z-south', name: '南方候选带', minLat: 18, maxLat: 30, minLon: 100, maxLon: 122 },
  { id: 'z-east', name: '东部候选带', minLat: 28, maxLat: 40, minLon: 115, maxLon: 130 },
];
