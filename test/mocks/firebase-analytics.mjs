import { mock } from "node:test";

const logEvent = mock.fn(async () => {});
const analytics = mock.fn(() => ({ logEvent }));
analytics.logEvent = logEvent;
export default analytics;
