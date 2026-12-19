import { setLocale } from '@/i18n/i18n';
import { settingsText } from '@/i18n/settingsText';

// Unit coverage: language changes and interpolation must not modify user-supplied values.
describe('settingsText', () => {
  afterEach(() => { setLocale('en'); });

  it('uses the current language each time a settings page renders', () => {
    setLocale('en');
    expect(settingsText('Visible models')).toBe('Visible models');
    setLocale('zh-CN');
    expect(settingsText('Visible models')).toBe('可用模型');
    setLocale('en');
    expect(settingsText('Visible models')).toBe('Visible models');
  });

  it('preserves dynamic names and does not interpolate their contents again', () => {
    setLocale('zh-CN');
    expect(settingsText('Alias for {0}', ['My 模型 {1}'])).toBe('My 模型 {1} 的显示别名');
  });

  it('retains unknown labels and missing placeholders', () => {
    setLocale('zh-CN');
    expect(settingsText('Custom provider')).toBe('Custom provider');
    expect(settingsText('Alias for {0}')).toBe('{0} 的显示别名');
  });
});
