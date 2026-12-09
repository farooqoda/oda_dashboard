import type { ReactNode } from 'react';
import { PageHeader, EmptyState } from './ui';
import { FEATURES, useFeatures, type FeatureKey } from '../lib/features';

/** Shows the page only when the account has the feature; otherwise a short note. */
export function FeatureGate({ feature, children }: { feature: FeatureKey; children: ReactNode }) {
  const { has } = useFeatures();
  if (has(feature)) return <>{children}</>;
  const label = FEATURES.find((f) => f.key === feature)?.label ?? 'This page';
  return (
    <>
      <PageHeader title={label} />
      <EmptyState title={`${label} is not part of your plan`}>
        Ask your administrator to switch it on, or upgrade your plan.
      </EmptyState>
    </>
  );
}
