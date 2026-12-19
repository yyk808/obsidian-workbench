export interface WorkbenchSettings {
  enhanceProperties: boolean;
  documentWidth: number;
  fontSize: number;
  lineHeight: number;
  centerImages: boolean;
  exportFolder: string;
  siteFolder: string;
  siteTitle: string;
}
export const DEFAULT_SETTINGS: WorkbenchSettings = {
  enhanceProperties: true,
  documentWidth: 740,
  fontSize: 17,
  lineHeight: 1.75,
  centerImages: true,
  exportFolder: '30 Release/31 Exports',
  siteFolder: '30 Release/34 Blog',
  siteTitle: 'Neon · Notes'
};
