export const RawState = ({ value }: { value: unknown }) => <pre className="store-raw">{JSON.stringify(value, null, 2)}</pre>;
