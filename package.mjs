import { build } from "esbuild";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
const files = Object.fromEntries(
  ["index.html", ...readdirSync("dist/assets").map((x) => "assets/" + x)].map(
    (x) => [
      x === "index.html" ? "/" : "/" + x,
      readFileSync("dist/" + x, "base64"),
    ],
  ),
);
const code = (
  await build({
    entryPoints: ["server.ts"],
    bundle: true,
    minify: true,
    platform: "node",
    format: "cjs",
    external: ["@aws-sdk/*"],
    define: { FILES: JSON.stringify(files) },
    write: false,
  })
).outputFiles[0].text;
const res = (Type, Properties) => ({ Type: "AWS::" + Type, Properties });
const ref = (Ref) => ({ Ref }),
  attr = (name, field = "Arn") => ({ "Fn::GetAtt": [name, field] }),
  sub = (s) => ({ "Fn::Sub": s });
const allow = (Action, Resource) => ({ Effect: "Allow", Action, Resource });
const stack = {
  Description: "FogRoute railway connection simulator",
  Resources: {
    Watches: res("DynamoDB::Table", {
      BillingMode: "PAY_PER_REQUEST",
      KeySchema: [{ AttributeName: "id", KeyType: "HASH" }],
      AttributeDefinitions: [{ AttributeName: "id", AttributeType: "S" }],
      TimeToLiveSpecification: { AttributeName: "expires", Enabled: true },
    }),
    Signals: res("SNS::Topic", {}),
    Role: res("IAM::Role", {
      AssumeRolePolicyDocument: {
        Version: "2012-10-17",
        Statement: [
          {
            Effect: "Allow",
            Principal: { Service: "lambda.amazonaws.com" },
            Action: "sts:AssumeRole",
          },
        ],
      },
      Policies: [
        {
          PolicyName: "FogRoute",
          PolicyDocument: {
            Version: "2012-10-17",
            Statement: [
              allow(
                [
                  "dynamodb:GetItem",
                  "dynamodb:DeleteItem",
                  "dynamodb:PutItem",
                  "dynamodb:Scan",
                ],
                attr("Watches"),
              ),
              allow("sns:Publish", ref("Signals")),
              allow(
                ["logs:CreateLogStream", "logs:PutLogEvents"],
                sub(
                  "arn:aws:logs:${AWS::Region}:${AWS::AccountId}:log-group:/aws/lambda/${AWS::StackName}-rail:*",
                ),
              ),
            ],
          },
        },
      ],
    }),
    Logs: res("Logs::LogGroup", {
      LogGroupName: sub("/aws/lambda/${AWS::StackName}-rail"),
      RetentionInDays: 7,
    }),
    App: res("Lambda::Function", {
      FunctionName: sub("${AWS::StackName}-rail"),
      Runtime: "nodejs22.x",
      Handler: "index.handler",
      Role: attr("Role"),
      Timeout: 25,
      MemorySize: 256,
      Environment: {
        Variables: { TABLE: ref("Watches"), TOPIC: ref("Signals") },
      },
      Code: { ZipFile: code },
    }),
    Web: res("ApiGatewayV2::Api", {
      Name: ref("AWS::StackName"),
      ProtocolType: "HTTP",
      Target: attr("App"),
    }),
    Access: res("Lambda::Permission", {
      FunctionName: ref("App"),
      Action: "lambda:InvokeFunction",
      Principal: "apigateway.amazonaws.com",
      SourceArn: sub(
        "arn:aws:execute-api:${AWS::Region}:${AWS::AccountId}:${Web}/*",
      ),
    }),
    Tick: res("Events::Rule", {
      ScheduleExpression: "rate(1 minute)",
      Targets: [{ Arn: attr("App"), Id: "RailMonitor" }],
    }),
    Timer: res("Lambda::Permission", {
      FunctionName: ref("App"),
      Action: "lambda:InvokeFunction",
      Principal: "events.amazonaws.com",
      SourceArn: attr("Tick"),
    }),
  },
  Outputs: { Dashboard: { Value: attr("Web", "ApiEndpoint") } },
};
writeFileSync("stack.json", JSON.stringify(stack));
console.log("Generated stack.json", JSON.stringify(stack).length);
