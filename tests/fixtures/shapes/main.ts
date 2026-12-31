import { launch } from '../../../src/launch.ts'
import { art, data, storageKeys } from './game.ts'

launch({ data, art, storageKeys, storage: () => localStorage })
