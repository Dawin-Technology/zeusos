/** /talent/:profileId/contracts — kept as an address; the contracts are a tab on the profile. */
import { Navigate, useParams } from 'react-router-dom';

export default function TalentContractsRedirect() {
  const { profileId } = useParams<{ profileId: string }>();
  return <Navigate to={profileId ? `/talent/${encodeURIComponent(profileId)}?tab=contracts` : '/talent'} replace />;
}
