/** A record on the site: where it is now and where it used to be. */
export type Addressed = { slug: string; former_slugs?: readonly string[] };

/** The record at an address. One that lives there wins over one that moved
 * away, so an old address can be taken by something new. */
export function recordAtAddress<T extends Addressed>(
  records: readonly T[],
  address: string,
): T | undefined {
  return (
    records.find((record) => record.slug === address) ??
    records.find((record) => record.former_slugs?.includes(address))
  );
}

/** Addresses as they are today, without repeats. One that nothing answers to
 * stays as it is written. */
export function currentAddresses(
  records: readonly Addressed[],
  addresses: readonly string[],
): string[] {
  return [
    ...new Set(
      addresses.map(
        (address) => recordAtAddress(records, address)?.slug ?? address,
      ),
    ),
  ];
}
