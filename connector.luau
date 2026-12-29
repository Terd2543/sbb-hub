-- ============================================================
--  2K Dashboard Bridge  (รันใน executor ของแต่ละตัว)
--  แต่ละตัวที่รันจะลงทะเบียนด้วยชื่อผู้เล่น -> เลือกในเว็บได้ว่าจะให้ตัวไหนโอน
-- ============================================================
if getgenv().DashBridge and getgenv().DashBridge.Stop then pcall(getgenv().DashBridge.Stop) end

local Players = game:GetService("Players")
local RS = game:GetService("ReplicatedStorage")
local HttpService = game:GetService("HttpService")
local LP = Players.LocalPlayer

local CFG = {
    -- server.js เติมสองค่านี้ให้เองตอนโหลดผ่าน https://<domain>/connector.luau
    URL = "__RELAY_URL__",
    KEY = "__RELAY_KEY__",
    StatsInterval = 2,        -- วินาที ที่ส่งสถานะขึ้นเว็บ
    BankRefresh = 4,          -- วินาที ที่ดึงยอดเงินจากธนาคาร
    FarmDelay = 0.4,
}

local Bridge = { Running = true, WS = nil, Bank = nil, BankAt = 0, AutoFarm = false }
getgenv().DashBridge = Bridge

local phoneRemotes = RS:WaitForChild("PhoneRemotes", 20)
local req = phoneRemotes and phoneRemotes:WaitForChild("BankRequest", 20)
if not req then warn("[Dash] ไม่พบ PhoneRemotes.BankRequest") return end

local loopState = RS:FindFirstChild("SaimaiLoopState")
local loopsFolder = loopState and loopState:FindFirstChild("Loops")

-- ---------- เรียกธนาคาร (กัน rate limit "ทำรายการเร็วเกินไป") ----------
local lastCall = 0
local function bankCall(...)
    local args = table.pack(...)
    local gap = 1.3 - (os.clock() - lastCall)
    if gap > 0 then task.wait(gap) end
    lastCall = os.clock()
    local ok, res = pcall(function()
        return req:InvokeServer(table.unpack(args, 1, args.n))
    end)
    if not ok then return nil, tostring(res) end
    return res
end

-- ---------- farm loops ----------
local function getLoops()
    local list = {}
    if not loopsFolder then return list end
    for _, f in ipairs(loopsFolder:GetChildren()) do
        if f:FindFirstChild("CollectTap") then list[#list + 1] = f.Name end
    end
    return list
end

local function tapAll()
    local n = 0
    if not loopsFolder then return 0 end
    for _, f in ipairs(loopsFolder:GetChildren()) do
        local ev = f:FindFirstChild("CollectTap")
        if ev and pcall(function() ev:FireServer() end) then n = n + 1 end
    end
    return n
end

-- ---------- items ----------
local function getItems()
    local out = {}
    local pd = LP:FindFirstChild("PlayerData")
    if not pd then return out end
    for _, v in ipairs(pd:GetChildren()) do
        if v:IsA("IntValue") and v.Value > 0 then out[v.Name] = v.Value end
    end
    return out
end

-- ---------- stats ----------
local function buildStats()
    local b = Bridge.Bank or {}
    local loops = getLoops()
    local hist = {}
    if type(b.history) == "table" then
        for i = 1, math.min(#b.history, 15) do
            local h = b.history[i]
            if type(h) == "table" then
                hist[#hist + 1] = {
                    kind = h.kind, other = h.other, amount = h.amount,
                    balance = h.balance, time = h.time, memo = h.memo, ref = h.ref,
                }
            end
        end
    end
    return {
        type = "stats",
        ts = os.time(),
        player = LP.Name,
        account = b.account,
        accountDisplay = b.accountDisplay,
        bank = b.bank or 0,
        cash = b.cash or 0,
        total = (b.bank or 0) + (b.cash or 0),
        farmLoops = #loops,
        loopNames = loops,
        autoFarm = Bridge.AutoFarm,
        items = getItems(),
        history = hist,
    }
end

local function send(tbl)
    local ws = Bridge.WS
    if not ws then return false end
    return (pcall(function() ws:Send(HttpService:JSONEncode(tbl)) end))
end

-- ---------- โอนเงินผ่านเลขบัญชี ----------
local function doTransfer(target, amount, memo)
    amount = tonumber(amount)
    if not amount or amount <= 0 then return false, "จำนวนเงินไม่ถูกต้อง" end
    amount = math.floor(amount)

    local lk, err = bankCall("lookup", "account", tostring(target))
    if not lk then return false, "lookup ล้มเหลว: " .. tostring(err) end
    if not lk.found then return false, tostring(lk.msg or "ไม่พบเลขบัญชีนี้") end

    local res, err2 = bankCall("transfer", lk.token, lk.userId, amount, tostring(memo or ""))
    if not res then return false, "transfer ล้มเหลว: " .. tostring(err2) end
    if res.ok then
        return true, ("โอน " .. amount .. " → " .. tostring(lk.name) .. " (" .. tostring(lk.account) .. ")")
    end
    return false, tostring(res.msg or "โอนไม่สำเร็จ")
end

-- ---------- commands จากเว็บ ----------
local function handleCmd(m)
    local id, action = m.id, m.action
    if action == "transfer" then
        local ok, msg = doTransfer(m.target, m.amount, m.memo)
        send({ type = "result", id = id, ok = ok, msg = msg })
        if ok then Bridge.BankAt = 0 end
    elseif action == "refresh" then
        Bridge.BankAt = 0
        send({ type = "result", id = id, ok = true, msg = "รีเฟรชยอดเงินแล้ว" })
    elseif action == "tap" then
        local n = tapAll()
        send({ type = "result", id = id, ok = true, msg = "เก็บ " .. n .. " loop" })
    elseif action == "autofarm" then
        Bridge.AutoFarm = m.value and true or false
        send({ type = "result", id = id, ok = true, msg = "AutoFarm = " .. tostring(Bridge.AutoFarm) })
    else
        send({ type = "result", id = id, ok = false, msg = "ไม่รู้จักคำสั่ง: " .. tostring(action) })
    end
end

-- ---------- websocket ----------
local function connect()
    local url = CFG.URL
    if not url:find("name=") then
        url = url .. "&name=" .. HttpService:UrlEncode(LP.Name)
    end
    if CFG.KEY ~= "" then url = url .. "&key=" .. HttpService:UrlEncode(CFG.KEY) end

    local ok, ws = pcall(function() return WebSocket.connect(url) end)
    if not ok or not ws then
        warn("[Dash] ต่อ WebSocket ไม่ได้: " .. tostring(ws))
        return false
    end
    Bridge.WS = ws
    print("[Dash] เชื่อมต่อแล้ว: " .. url)

    ws.OnMessage:Connect(function(msg)
        local okd, data = pcall(function() return HttpService:JSONDecode(msg) end)
        if okd and type(data) == "table" and data.type == "cmd" then
            task.spawn(function() pcall(handleCmd, data) end)
        end
    end)
    ws.OnClose:Connect(function()
        print("[Dash] WebSocket ปิด")
        if Bridge.WS == ws then Bridge.WS = nil end
    end)
    return true
end

-- ---------- main loop ----------
task.spawn(function()
    while Bridge.Running do
        if not Bridge.WS then
            connect()
            task.wait(3)
        else
            if os.clock() - Bridge.BankAt > CFG.BankRefresh then
                local init = bankCall("init")
                if init and type(init) == "table" then Bridge.Bank = init end
                Bridge.BankAt = os.clock()
            end
            send(buildStats())
            task.wait(CFG.StatsInterval)
        end
    end
end)

task.spawn(function()
    while Bridge.Running do
        if Bridge.AutoFarm then pcall(tapAll) end
        task.wait(CFG.FarmDelay)
    end
end)

function Bridge.Stop()
    Bridge.Running = false
    if Bridge.WS then pcall(function() Bridge.WS:Close() end) end
    Bridge.WS = nil
    print("[Dash] หยุดแล้ว")
end

print("[Dash] bridge เริ่มทำงาน — หยุดด้วย getgenv().DashBridge.Stop()")
