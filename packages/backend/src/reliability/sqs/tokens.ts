/** Injection tokens for the SQS consumer composition. */
export const SQS_TRANSPORT = Symbol.for('hs.reliability.sqs.transport');
export const SQS_HANDLERS = Symbol.for('hs.reliability.sqs.handlers');
export const INBOX_DELIVERER = Symbol.for('hs.reliability.sqs.inbox');
export const SQS_CONSUMER_OPTIONS = Symbol.for('hs.reliability.sqs.options');
