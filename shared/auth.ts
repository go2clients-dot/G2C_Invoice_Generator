export const emailPattern=/^[a-z0-9.!#$%&'*+/=?^_{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i
export const normalizeEmail=(email:string)=>email.trim().toLowerCase()
export const inactivityMs=30*60_000
export const sessionLifetimeMs=12*60*60_000
