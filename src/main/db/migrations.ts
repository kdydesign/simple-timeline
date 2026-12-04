import {addPlanTransferIds} from './plan-transfer'
import {addSharingRoles} from './sharing/roles'
import {addNotificationControls} from './notifications'
import {addPersonalHolidays} from './personal-holidays'
import {addSharingExtras} from './sharing/extras'
import { addChangeNotifications } from './sharing/change-schema'
import type { DatabaseHandle } from './repository'
import { createSchema } from './schema'
import { addReminders } from './reminders'
import { addSharing } from './sharing/schema'
export interface Migration {
  version: number
  up(db: DatabaseHandle): void
}
export const migrations: Migration[] = [{ version: 1, up: createSchema }, { version: 2, up: addReminders }, { version: 3, up: addSharing }, { version: 4, up: db => db.exec("ALTER TABLE sharing_devices ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0 CHECK(deleted IN (0,1) AND (deleted=0 OR revoked=1))") }, { version:5, up:addChangeNotifications }, {version:6,up:addNotificationControls}, {version:7,up:addSharingExtras}, {version:8,up:addPersonalHolidays}, {version:9,up:addSharingRoles}, {version:10,up:addPlanTransferIds}]
