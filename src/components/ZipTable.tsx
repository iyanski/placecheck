// ZIP codes by post office area, for cities with several (Metro Manila, Davao and a few others).
// Shared by the place page and its prerendered copy.
import { useEffect, useState } from 'react';
import { Chip, MonoTh, Section, TableWrap } from './ui';
import { POSTAL_SRC } from '../lib/sources';
import { zipLabel, zipsFor, type ZipArea } from '../lib/postal';
import { Link } from '../lib/router';
import { t } from '../i18n';

/** "ZIP 2900", or for a town with several, the range linking to the full list (href, default #postal). */
export function ZipChip({ psgc, href = '#postal' }: { psgc: string; href?: string }) {
  const [zips, setZips] = useState<ZipArea[]>([]);
  useEffect(() => {
    let live = true;
    zipsFor(psgc).then((z) => live && setZips(z), () => live && setZips([]));
    return () => { live = false; };
  }, [psgc]);
  if (!zips.length) return null;
  const chip = <Chip className="border-ed-rule-strong text-ed-ink-2">{t('ZIP {zip}', { zip: zipLabel(zips) })}</Chip>;
  if (zips.length === 1) return chip;
  const label = t('See all {n} ZIP codes', { n: zips.length });
  return href.startsWith('#')
    ? <a href={href} className="inline-flex no-underline hover:opacity-80" title={label}>{chip}</a>
    : <Link href={href} className="inline-flex no-underline hover:opacity-80" title={label}>{chip}</Link>;
}

export function ZipSection({ place, zips }: { place: string; zips: ZipArea[] }) {
  return (
    <Section id="postal" title={t('ZIP codes')} status="live" meta={t('{n} codes', { n: zips.length })} sources={[POSTAL_SRC]}
      lede={t('{place} has a ZIP code for each post office area. The town’s main ZIP code has no area name.', { place })}>
      <TableWrap>
        <table className="w-full max-w-3xl border-collapse text-[14px]">
          <caption className="visually-hidden">{t('ZIP codes of {place}', { place })}</caption>
          <thead className="border-b border-ed-line"><tr><MonoTh>{t('ZIP code')}</MonoTh><MonoTh>{t('Post office area')}</MonoTh></tr></thead>
          <tbody>
            {zips.map((z) => (
              <tr key={z.zip} className="border-b border-ed-rule">
                <td className="w-28 py-2 pr-4 font-mono-ed tabular-nums">{z.zip}</td>
                <td className="py-2 pl-4 text-ed-ink-2">{z.area || place}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Section>
  );
}
