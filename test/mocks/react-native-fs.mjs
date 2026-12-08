import { mock } from "node:test";

const RNFS = {
  CachesDirectoryPath: "/cache",
  exists: mock.fn(async () => false),
  mkdir: mock.fn(async () => {}),
  stat: mock.fn(async () => ({ size: 0 })),
  unlink: mock.fn(async () => {}),
  moveFile: mock.fn(async () => {}),
  getFSInfo: mock.fn(async () => ({ freeSpace: Number.MAX_SAFE_INTEGER })),
  writeFile: mock.fn(async () => {}),
  downloadFile: mock.fn(() => ({ promise: Promise.resolve({ statusCode: 200 }) }))
};
export default RNFS;
