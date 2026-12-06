export {
  createMatchingApi,
  matchingApiFromConfig,
  type AcceptedOpportunity,
  type DeclinedOpportunity,
  type MatchingApi,
  type Opportunity,
  type OpportunityListParams,
  type OpportunityPage,
} from './api.js';
export {
  OPPORTUNITY_STATUS_LABELS,
  canDecide,
  coarseAreaLabel,
  decisionFor,
  distanceLabel,
  isExpired,
  quoteDeadlineLabel,
  remainingLabel,
  scheduleLabel,
  type OpportunityDecision,
} from './opportunity.js';
