/** 自有品牌标记：蓝色圆角底 + 白色对话气泡；与 Android 自适应图标同一套图形 */
export const BrandMark = ({ className }: { className?: string }) => (
  <svg className={className} viewBox="0 0 64 64" aria-hidden="true">
    <rect width="64" height="64" rx="16" fill="var(--dsw-alias-brand-primary)" />
    <path
      d="M16 20a8 8 0 0 1 8-8h16a8 8 0 0 1 8 8v12a8 8 0 0 1-8 8H31l-9 8v-8h-2a8 8 0 0 1-8-8V20z"
      fill="#fff"
    />
    <circle cx="26" cy="26" r="2.2" fill="var(--dsw-alias-brand-primary)" />
    <circle cx="32" cy="26" r="2.2" fill="var(--dsw-alias-brand-primary)" />
    <circle cx="38" cy="26" r="2.2" fill="var(--dsw-alias-brand-primary)" />
  </svg>
)
