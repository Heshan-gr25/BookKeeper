package repository_test

import (
	"context"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestRuntimeRolePrivileges(t *testing.T) {
	databaseURL := strings.TrimSpace(os.Getenv("TEST_RUNTIME_DATABASE_URL"))
	if databaseURL == "" {
		t.Skip("set TEST_DATABASE_URL and TEST_RUNTIME_DATABASE_URL to run the PostgreSQL runtime-role integration test")
	}
	ownerDatabaseURL := strings.TrimSpace(os.Getenv("TEST_DATABASE_URL"))
	if ownerDatabaseURL == "" {
		t.Skip("set TEST_DATABASE_URL and TEST_RUNTIME_DATABASE_URL to run the PostgreSQL runtime-role integration test")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	pool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		t.Fatalf("parse runtime database URL: %v", err)
	}
	defer pool.Close()

	ownerPool, err := pgxpool.New(ctx, ownerDatabaseURL)
	if err != nil {
		t.Fatalf("parse owner database URL: %v", err)
	}
	defer ownerPool.Close()

	if err := pool.Ping(ctx); err != nil {
		t.Fatalf("connect with TEST_RUNTIME_DATABASE_URL: %v", err)
	}
	if err := ownerPool.Ping(ctx); err != nil {
		t.Fatalf("connect with TEST_DATABASE_URL: %v", err)
	}

	var roleName, ownerName string
	var isSuperuser, canCreateDatabase, canCreateRole, inheritsRoles, bypassesRLS bool
	err = pool.QueryRow(ctx, `
		SELECT rolname, rolsuper, rolcreatedb, rolcreaterole, rolinherit, rolbypassrls
		FROM pg_roles
		WHERE rolname = current_user
	`).Scan(&roleName, &isSuperuser, &canCreateDatabase, &canCreateRole, &inheritsRoles, &bypassesRLS)
	if err != nil {
		t.Fatalf("inspect connected database role: %v", err)
	}
	if err := ownerPool.QueryRow(ctx, `SELECT current_user`).Scan(&ownerName); err != nil {
		t.Fatalf("inspect owner database role: %v", err)
	}
	if roleName != "bookkeeper_app" {
		t.Fatalf("runtime connection uses role %q, want bookkeeper_app", roleName)
	}
	if ownerName == roleName {
		t.Fatal("TEST_DATABASE_URL and TEST_RUNTIME_DATABASE_URL must use separate database roles")
	}
	var hasRoleMembership bool
	err = pool.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1
			FROM pg_auth_members
			WHERE member = (SELECT oid FROM pg_roles WHERE rolname = current_user)
		)
	`).Scan(&hasRoleMembership)
	if err != nil {
		t.Fatalf("check runtime role memberships: %v", err)
	}
	if isSuperuser || canCreateDatabase || canCreateRole || inheritsRoles || bypassesRLS || hasRoleMembership {
		t.Fatalf("runtime role has elevated attributes: superuser=%t createdb=%t createrole=%t inherit=%t bypassrls=%t membership=%t",
			isSuperuser, canCreateDatabase, canCreateRole, inheritsRoles, bypassesRLS, hasRoleMembership)
	}

	var ownedTableCount int
	err = pool.QueryRow(ctx, `
		SELECT count(*)
		FROM pg_class AS relation
		JOIN pg_namespace AS schema ON schema.oid = relation.relnamespace
		WHERE schema.nspname = 'public'
			AND relation.relkind IN ('r', 'p')
			AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)
	`).Scan(&ownedTableCount)
	if err != nil {
		t.Fatalf("check application table ownership: %v", err)
	}
	if ownedTableCount != 0 {
		t.Fatalf("runtime role owns %d application table(s)", ownedTableCount)
	}

	var ownsPublicSchema, canCreateInPublic, canCreateInDatabase bool
	err = pool.QueryRow(ctx, `
		SELECT public_schema.nspowner = (SELECT oid FROM pg_roles WHERE rolname = current_user),
			has_schema_privilege(current_user, 'public', 'CREATE'),
			has_database_privilege(current_user, current_database(), 'CREATE')
		FROM pg_namespace AS public_schema
		WHERE public_schema.nspname = 'public'
	`).Scan(&ownsPublicSchema, &canCreateInPublic, &canCreateInDatabase)
	if err != nil {
		t.Fatalf("check schema creation privileges: %v", err)
	}
	if ownsPublicSchema || canCreateInPublic || canCreateInDatabase {
		t.Fatalf("runtime role can alter schema objects: owns_public_schema=%t create_in_public=%t create_in_database=%t",
			ownsPublicSchema, canCreateInPublic, canCreateInDatabase)
	}

	var tableCount, tablePrivilegeFailures int
	err = pool.QueryRow(ctx, `
		SELECT count(*),
			count(*) FILTER (WHERE NOT (
				has_table_privilege(current_user, relation.oid, 'SELECT')
				AND has_table_privilege(current_user, relation.oid, 'INSERT')
				AND has_table_privilege(current_user, relation.oid, 'UPDATE')
				AND (CASE WHEN relation.relname = 'daily_cash_openings'
					THEN NOT has_table_privilege(current_user, relation.oid, 'DELETE')
					ELSE has_table_privilege(current_user, relation.oid, 'DELETE') END)
			))
		FROM pg_class AS relation
		JOIN pg_namespace AS schema ON schema.oid = relation.relnamespace
		WHERE schema.nspname = 'public'
			AND relation.relkind IN ('r', 'p')
			AND relation.relname <> 'goose_db_version'
	`).Scan(&tableCount, &tablePrivilegeFailures)
	if err != nil {
		t.Fatalf("check application table CRUD grants: %v", err)
	}
	if tableCount == 0 {
		t.Fatal("no application tables found; apply database migrations before running this test")
	}
	if tablePrivilegeFailures != 0 {
		t.Fatalf("runtime role lacks one or more CRUD grants on %d of %d application table(s)",
			tablePrivilegeFailures, tableCount)
	}

	var sequenceCount, sequencePrivilegeFailures int
	err = pool.QueryRow(ctx, `
		SELECT count(*),
			count(*) FILTER (WHERE NOT (
				has_sequence_privilege(current_user, sequence.oid, 'USAGE')
				AND has_sequence_privilege(current_user, sequence.oid, 'SELECT')
				AND has_sequence_privilege(current_user, sequence.oid, 'UPDATE')
			))
		FROM pg_class AS sequence
		JOIN pg_namespace AS schema ON schema.oid = sequence.relnamespace
		WHERE schema.nspname = 'public'
			AND sequence.relkind = 'S'
	`).Scan(&sequenceCount, &sequencePrivilegeFailures)
	if err != nil {
		t.Fatalf("check application sequence grants: %v", err)
	}
	if sequenceCount > 0 && sequencePrivilegeFailures != 0 {
		t.Fatalf("runtime role lacks one or more sequence grants on %d of %d application sequence(s)",
			sequencePrivilegeFailures, sequenceCount)
	}

	var canReadMigrationVersion, canWriteMigrationVersion bool
	err = pool.QueryRow(ctx, `
		SELECT has_table_privilege(current_user, 'public.goose_db_version', 'SELECT'),
			has_table_privilege(current_user, 'public.goose_db_version', 'INSERT')
				OR has_table_privilege(current_user, 'public.goose_db_version', 'UPDATE')
				OR has_table_privilege(current_user, 'public.goose_db_version', 'DELETE')
				OR has_table_privilege(current_user, 'public.goose_db_version', 'TRUNCATE')
	`).Scan(&canReadMigrationVersion, &canWriteMigrationVersion)
	if err != nil {
		t.Fatalf("check migration version table grants: %v", err)
	}
	if !canReadMigrationVersion || canWriteMigrationVersion {
		t.Fatalf("runtime role migration-table grants: select=%t write=%t; want read-only",
			canReadMigrationVersion, canWriteMigrationVersion)
	}

	var ownerTableCount, defaultTablePrivileges, defaultSequencePrivileges int
	err = ownerPool.QueryRow(ctx, `
		SELECT
			(SELECT count(*)
				FROM pg_class AS relation
				JOIN pg_namespace AS schema ON schema.oid = relation.relnamespace
				WHERE schema.nspname = 'public'
					AND relation.relkind IN ('r', 'p')
					AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)
			),
			(SELECT count(DISTINCT acl.privilege_type)
				FROM pg_default_acl AS defaults
				CROSS JOIN LATERAL aclexplode(defaults.defaclacl) AS acl
				WHERE defaults.defaclrole = (SELECT oid FROM pg_roles WHERE rolname = current_user)
					AND defaults.defaclnamespace = 'public'::regnamespace
					AND defaults.defaclobjtype = 'r'
					AND acl.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'bookkeeper_app')
					AND acl.privilege_type IN ('SELECT', 'INSERT', 'UPDATE', 'DELETE')
			),
			(SELECT count(DISTINCT acl.privilege_type)
				FROM pg_default_acl AS defaults
				CROSS JOIN LATERAL aclexplode(defaults.defaclacl) AS acl
				WHERE defaults.defaclrole = (SELECT oid FROM pg_roles WHERE rolname = current_user)
					AND defaults.defaclnamespace = 'public'::regnamespace
					AND defaults.defaclobjtype = 'S'
					AND acl.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'bookkeeper_app')
					AND acl.privilege_type IN ('USAGE', 'SELECT', 'UPDATE')
			)
	`).Scan(&ownerTableCount, &defaultTablePrivileges, &defaultSequencePrivileges)
	if err != nil {
		t.Fatalf("check migration-owner default grants: %v", err)
	}
	if ownerTableCount == 0 {
		t.Fatal("TEST_DATABASE_URL does not own any application tables")
	}
	if defaultTablePrivileges != 4 {
		t.Fatalf("migration owner has %d of 4 required default table grants for bookkeeper_app",
			defaultTablePrivileges)
	}
	if defaultSequencePrivileges != 3 {
		t.Fatalf("migration owner has %d of 3 required default sequence grants for bookkeeper_app",
			defaultSequencePrivileges)
	}
}
