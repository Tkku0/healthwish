package com.healthwish.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.healthwish.app.security.AppLockManager

private val BgDark = Color(0xFF09090F)
private val CardDark = Color(0xFF12121B)
private val LimeAccent = Color(0xFFA8EE4A)
private val EmeraldAccent = Color(0xFF34D399)
private val TextMuted = Color(0xFF9CA3AF)
private val ErrorRed = Color(0xFFF87171)

/**
 * Native password-only lock screen.
 * No fingerprint / face / biometric option — only the saved screen lock password unlocks HealthWish.
 */
@Composable
fun LockGate(onUnlocked: () -> Unit) {
    val ctx = LocalContext.current
    var password by remember { mutableStateOf("") }
    var showPassword by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }

    fun submit() {
        if (password.isBlank()) {
            error = "Password daalo"
            return
        }
        if (AppLockManager.checkPassword(ctx, password)) {
            error = ""
            password = ""
            onUnlocked()
        } else {
            error = "Galat password — dobara try karo"
            password = ""
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    colors = listOf(Color(0xFF101912), BgDark, Color(0xFF0D0E16))
                )
            )
            .safeDrawingPadding()
            .imePadding()
            .padding(horizontal = 24.dp),
        contentAlignment = Alignment.Center
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .widthIn(max = 380.dp)
                .clip(RoundedCornerShape(28.dp))
                .background(CardDark.copy(alpha = 0.94f))
                .border(1.dp, Color.White.copy(alpha = 0.10f), RoundedCornerShape(28.dp))
                .padding(28.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(72.dp)
                    .clip(RoundedCornerShape(22.dp))
                    .background(Brush.linearGradient(listOf(LimeAccent, EmeraldAccent)))
                    .padding(2.dp)
                    .clip(RoundedCornerShape(20.dp))
                    .background(Color(0xFF0C0C13)),
                contentAlignment = Alignment.Center
            ) {
                Text("🔒", fontSize = 32.sp)
            }

            Text(
                text = "HealthWish Locked",
                color = Color.White,
                fontSize = 22.sp,
                fontWeight = FontWeight.Bold
            )

            Text(
                text = "Sirf screen lock password se unlock hoga",
                color = TextMuted,
                fontSize = 13.sp,
                textAlign = TextAlign.Center
            )

            OutlinedTextField(
                value = password,
                onValueChange = {
                    if (it.length <= 32) {
                        password = it
                        if (error.isNotEmpty()) error = ""
                    }
                },
                label = { Text("Screen Lock Password") },
                singleLine = true,
                visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(
                    keyboardType = KeyboardType.Password,
                    imeAction = ImeAction.Done
                ),
                keyboardActions = KeyboardActions(onDone = { submit() }),
                trailingIcon = {
                    TextButton(onClick = { showPassword = !showPassword }) {
                        Text(
                            if (showPassword) "Hide" else "Show",
                            color = LimeAccent,
                            fontSize = 12.sp
                        )
                    }
                },
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = LimeAccent,
                    unfocusedBorderColor = Color.White.copy(alpha = 0.16f),
                    focusedTextColor = Color.White,
                    unfocusedTextColor = Color.White,
                    cursorColor = LimeAccent,
                    focusedLabelColor = LimeAccent,
                    unfocusedLabelColor = TextMuted
                ),
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth()
            )

            if (error.isNotEmpty()) {
                Text(
                    text = error,
                    color = ErrorRed,
                    fontSize = 12.sp,
                    textAlign = TextAlign.Center
                )
            }

            Button(
                onClick = { submit() },
                enabled = password.isNotBlank(),
                shape = RoundedCornerShape(16.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = LimeAccent,
                    contentColor = Color(0xFF0D1207),
                    disabledContainerColor = LimeAccent.copy(alpha = 0.30f),
                    disabledContentColor = Color(0xFF0D1207).copy(alpha = 0.6f)
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp)
            ) {
                Text("Unlock", fontSize = 15.sp, fontWeight = FontWeight.Bold)
            }

            Text(
                text = "Password-only protection active",
                color = Color.White.copy(alpha = 0.35f),
                fontSize = 11.sp
            )
        }
    }
}
