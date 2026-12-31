module.exports = {
    preset: 'ts-jest',
    maxWorkers: 1,
    testPathIgnorePatterns: ["/node_modules/", "/tests/integration/"],
    setupFiles: ["<rootDir>/tests/setup-tests.ts"],
    moduleNameMapper: {
        "^infra/(.*)$": "<rootDir>/src/infra/$1",
        "^domain/(.*)$": "<rootDir>/src/domain/$1",
        "^services/(.*)$": "<rootDir>/src/services/$1",
        "^repositories/(.*)$": "<rootDir>/src/repositories/$1",
        "^mappers/(.*)$": "<rootDir>/src/mappers/$1",
        "^shared/(.*)$": "<rootDir>/src/shared/$1",
        "^interfaces/(.*)$": "<rootDir>/src/interfaces/$1",
        "^enums/(.*)$": "<rootDir>/src/enums/$1",
        "^src/(.*)$": "<rootDir>/src/$1",
    },
}
