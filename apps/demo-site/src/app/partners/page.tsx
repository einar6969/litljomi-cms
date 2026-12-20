import { cms } from '../../lib/cms';
import { Partner, type PartnerItem } from './partner';

/**
 * Every partner, in the order the editors gave them: the bundle's own order, kept as it is. The demo
 * module declares this page as the proof of that order, so it stays one plain list.
 */
export default async function PartnersPage() {
  const partners = await cms().getEntries<PartnerItem['data']>('partner');
  return (
    <main>
      <h1>Samstarfsaðilar</h1>
      <ul>
        {partners.map((partner) => (
          <Partner key={partner.id} partner={partner} />
        ))}
      </ul>
    </main>
  );
}
