import {app} from 'electron'
import {resolve,relative,isAbsolute} from 'node:path'
import {tmpdir} from 'node:os'
import {claimDesktopInstance} from '../../src/main/desktop-launch'

const requested = process.env.SIMPLE_TIMELINE_TEST_PROFILE;
if (!requested) throw Error("Test profile required");
const profile = resolve(requested),
  rel = relative(tmpdir(), profile);
if (
  isAbsolute(rel) ||
  rel.startsWith("..") ||
  !rel.startsWith("simple-timeline-")
)
  throw Error("Isolated temporary profile required");
// Direct file launches set appPath to the file's directory. Use Electron's
// default-entry setter to point the isolated test bundle at its package root.
(app as typeof app & {setAppPath(path:string):void}).setAppPath(resolve(__dirname, "../../.."));
const launch = claimDesktopInstance(profile)
if (launch) void import('./main').then(({startTestApp}) => startTestApp(launch)).catch(error => {
  console.error(error)
  app.exit(1)
})
