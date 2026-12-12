'use strict';

/**
 * 9-Point Self-Verification Engine.
 * Prevents claiming success if execution failed, exitCode != 0, or required files are missing.
 */
function verifyExecution({
  understoodRequest = true,
  usedRightTool = true,
  exitCode = 0,
  output = '',
  error = '',
  expectedFiles = [],
  actualFiles = [],
  hasSecurityRisk = false,
}) {
  const checks = {
    understood_request: Boolean(understoodRequest),
    used_right_tool: Boolean(usedRightTool),
    execution_succeeded: Number(exitCode) === 0 && !error,
    output_matches_goal: Boolean(String(output || '').trim().length > 0 || actualFiles.length > 0),
    no_errors: !String(error || '').trim(),
    no_missing_files: expectedFiles.every(f => actualFiles.includes(f)),
    needs_retry: Number(exitCode) !== 0,
    no_security_risks: !hasSecurityRisk,
  };

  const canDeliver =
    checks.understood_request &&
    checks.used_right_tool &&
    checks.execution_succeeded &&
    checks.output_matches_goal &&
    checks.no_errors &&
    checks.no_missing_files &&
    checks.no_security_risks;

  return {
    canDeliver,
    checks,
    verdict: canDeliver ? 'VERIFIED_READY_FOR_DELIVERY' : 'VERIFICATION_FAILED',
  };
}

module.exports = { verifyExecution };
