import { mock } from "node:test";

const logEvent = mock.fn(async () => {});
const setUserProperty = mock.fn(async () => {});
const analytics = mock.fn(() => ({ logEvent, setUserProperty }));
analytics.logEvent = logEvent;
analytics.setUserProperty = setUserProperty;
export default analytics;

// Modular API
export const getAnalytics = () => analytics();
const modularLogEvent = (instance, name, params) => instance.logEvent(name, params);
export { modularLogEvent as logEvent };
