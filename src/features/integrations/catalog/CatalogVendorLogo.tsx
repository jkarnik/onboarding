export function CatalogVendorLogo({ src, name }: { src: string; name: string }) {
  return (
    <span
      style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        height: 32, padding: '4px 10px', borderRadius: 8,
        background: '#ffffff', flexShrink: 0,
      }}
    >
      <img src={src} alt={name} style={{ height: 20, width: 'auto', display: 'block' }} />
    </span>
  )
}
