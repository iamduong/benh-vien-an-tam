import { StaffEditScreen } from "@/components/internal/trang-tong/staff-edit-screen";

export default async function StaffEditPage({
  params,
}: {
  params: Promise<{ accountUuid: string }>;
}) {
  const { accountUuid } = await params;
  return <StaffEditScreen accountUuid={accountUuid} />;
}
