/**
 * Type stubs for not-yet-installed dependencies
 * Phase 2에서 실제 패키지 설치 후 제거
 */

declare module 'mixpanel-browser' {
  const mixpanel: any;
  export default mixpanel;
}

declare module '@supabase/supabase-js' {
  export function createClient(url: string, key: string, options?: any): any;
}
