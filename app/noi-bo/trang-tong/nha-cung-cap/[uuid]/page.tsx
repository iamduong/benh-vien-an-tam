import { ProviderDetailScreen } from "@/components/internal/trang-tong/warehouse-management";

export default async function ProviderDetailPage({ params }: { params: Promise<{ uuid: string }> }) {
  const { uuid } = await params;
  return <ProviderDetailScreen uuid={uuid} />;
}
